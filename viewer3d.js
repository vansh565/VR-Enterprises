/* =====================================================================
   VR Enterprises — 3D bottle viewer (plain WebGL, no library)
   Models are in assets/3d/<image>.js and load only when 3D View is opened.
   Usage: const v = await VR3D.open(container, "shudh-1l-round"); v.destroy();
   ===================================================================== */
(function () {
  "use strict";

  const VS = `
    attribute vec3 aPos, aNor; attribute vec2 aUv;
    uniform mat4 uProj; uniform mat3 uRot; uniform vec3 uOff, uCentre; uniform float uDist;
    varying vec3 vPos, vNor, vView; varying vec2 vUv;
    void main() {
      vPos = aPos; vUv = aUv;
      vNor = uRot * aNor;
      vec3 p = uRot * (aPos + uOff - uCentre);
      p.z -= uDist;
      vView = p;
      gl_Position = uProj * vec4(p, 1.0);
    }`;
  // uMode 0: oil bottle, 1: carton, 2: solid colour, 3: paper label, 4: floor shadow
  const FS = `
    precision highp float;
    varying vec3 vPos, vNor, vView; varying vec2 vUv;
    uniform sampler2D uTex; uniform int uMode; uniform float uSquare, uHalf; uniform vec3 uColor;
    vec3 face(float x) { return texture2D(uTex, vec2(0.5 + 0.5 * x / uHalf, 0.5 - vPos.y)).rgb; }
    float strip(float x, float at, float w) { return smoothstep(w, w * 0.45, abs(x - at)); }
    void main() {
      if (uMode == 4) {
        float d = length(vUv - 0.5) * 2.0;
        gl_FragColor = vec4(0.0, 0.0, 0.0, 0.34 * pow(max(1.0 - d, 0.0), 1.6));
        return;
      }
      vec3 n = normalize(vNor), v = normalize(-vView);
      vec3 r = reflect(-v, n);
      float facing = max(dot(n, v), 0.0);
      float diff = max(dot(n, normalize(vec3(-0.35, 0.5, 0.85))), 0.0);
      // two tall studio lights, one each side
      float soft = strip(r.x, -0.62, 0.17) * 0.8 + strip(r.x, 0.72, 0.1) * 0.45;
      soft *= smoothstep(0.75, 0.35, abs(r.y));
      vec3 c;
      if (uMode == 0) {
        float rad = max(length(vPos.xz), 1e-4);
        vec2 d = vPos.xz / rad;
        vec3 sum = vec3(0.0); float total = 0.0;
        // the moulded pattern repeats round the bottle: 4 faces if square, 6 panels if round
        float count = uSquare > 0.5 ? 4.0 : 6.0;
        float edge = cos(3.14159265 / count);
        for (int k = 0; k < 6; k++) {
          if (float(k) >= count) break;
          float a = 6.2831853 * float(k) / count;
          vec2 f = vec2(sin(a), cos(a));
          float w = smoothstep(-0.035, 0.035, dot(d, f) - edge);
          sum += w * face(vPos.x * f.y - vPos.z * f.x);
          total += w;
        }
        c = sum / max(total, 1e-3);
        // oil looks deeper towards the edges and glows where light passes through
        c *= mix(0.42, 1.08, smoothstep(0.0, 0.75, facing));
        c += c * vec3(0.5, 0.26, 0.05) * pow(facing, 4.0) * 0.5;
        float rim = pow(1.0 - facing, 3.0);
        c += soft * 0.42 + rim * vec3(0.3, 0.27, 0.22);
      } else if (uMode == 3) {
        c = texture2D(uTex, vUv).rgb;
        c *= 0.66 + 0.4 * diff;
        c *= mix(0.72, 1.0, smoothstep(0.0, 0.5, facing));
        c += soft * 0.07;
      } else if (uMode == 1) {
        c = texture2D(uTex, vUv).rgb * (0.72 + 0.36 * diff);
      } else {
        c = uColor * (0.72 + 0.36 * diff) + soft * 0.25;
      }
      gl_FragColor = vec4(c, 1.0);
    }`;

  const loading = {};
  function loadModel(key) {
    const have = () => (window.VR_3D || {})[key];
    if (have()) return Promise.resolve(have());
    if (!loading[key]) {
      loading[key] = new Promise((resolve, reject) => {
        const s = document.createElement("script");
        s.src = `assets/3d/${encodeURIComponent(key)}.js`;
        s.onload = () => (have() ? resolve(have()) : reject(new Error("3D model is empty")));
        s.onerror = () => reject(new Error("3D model not found"));
        document.head.appendChild(s);
      }).catch((err) => {
        delete loading[key]; // allow another try
        throw err;
      });
    }
    return loading[key];
  }

  const loadImage = (src) =>
    new Promise((resolve, reject) => {
      const i = new Image();
      i.onload = () => resolve(i);
      i.onerror = () => reject(new Error("3D texture failed"));
      i.src = src;
    });

  /* ---- Geometry: grids of points with smooth normals ---- */
  function grid(rows, cols, at) {
    const pos = [], nor = [], uv = [], idx = [];
    const sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
    for (let i = 0; i <= rows; i++)
      for (let j = 0; j <= cols; j++) {
        const p = at(i, j);
        const a = sub(at(Math.min(i + 1, rows), j), at(Math.max(i - 1, 0), j));
        const b = sub(at(i, j + 1), at(i, j - 1));
        const n = [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
        const l = Math.hypot(n[0], n[1], n[2]);
        pos.push(p[0], p[1], p[2]);
        if (l > 1e-12) nor.push(n[0] / l, n[1] / l, n[2] / l);
        else nor.push(0, i < rows / 2 ? 1 : -1, 0);
        uv.push(0, 0);
        if (i < rows && j < cols) {
          const k = i * (cols + 1) + j;
          idx.push(k, k + cols + 1, k + 1, k + 1, k + cols + 1, k + cols + 2);
        }
      }
    return { pos, nor, uv, idx };
  }

  function bottleMesh(m) {
    const prof = m.profile, n = prof.length, max = Math.max(...prof), SEG = 96;
    return grid(n + 1, SEG, (i, j) => {
      const k = Math.min(Math.max(i - 1, 0), n - 1);
      const y = 0.5 - k / (n - 1);
      if (i === 0 || i === n + 1) return [0, y, 0];
      const a = (j / SEG) * Math.PI * 2;
      const s = Math.sin(a), c = Math.cos(a);
      let r = prof[k];
      if (m.square) {
        // round neck and cap, rounded-square body
        const t = Math.min(Math.max((r / max - 0.6) / 0.3, 0), 1);
        const e = 2 + 4 * t * t;
        r /= Math.pow(Math.pow(Math.abs(s), e) + Math.pow(Math.abs(c), e), 1 / e);
      }
      return [r * s, y, r * c];
    });
  }

  /** The sticker: a thin sleeve just outside the bottle, wrapped once around. */
  function labelMesh(m) {
    const l = m.label, SEG = 144, E = m.square ? 6 : 2;
    const at = (i, j) => {
      const a = (j / SEG) * Math.PI * 2, s = Math.sin(a), c = Math.cos(a);
      const r = l.r / Math.pow(Math.pow(Math.abs(s), E) + Math.pow(Math.abs(c), E), 1 / E);
      return [r * s, l.top + (l.bottom - l.top) * i, r * c];
    };
    const mesh = grid(1, SEG, at);
    const run = [0];
    for (let j = 1; j <= SEG; j++) {
      const p = at(0, j - 1), q = at(0, j);
      run.push(run[j - 1] + Math.hypot(q[0] - p[0], q[2] - p[2]));
    }
    mesh.uv = [];
    for (let i = 0; i <= 1; i++) for (let j = 0; j <= SEG; j++) mesh.uv.push(run[j] / run[SEG] + l.front, i);
    return mesh;
  }

  /** Sticker artwork with this bottle's own net quantity printed on it. */
  async function labelImage(m) {
    const art = await loadModel(m.square ? "label-square" : "label-round");
    const [base, patch] = await Promise.all([loadImage(art.img), m.label.patch ? loadImage(m.label.patch) : null]);
    const c = document.createElement("canvas");
    c.width = 2048;
    c.height = 1024;
    const g = c.getContext("2d");
    g.drawImage(base, 0, 0, 2048, 1024);
    if (patch) g.drawImage(patch, art.qty[0] * 2048, art.qty[1] * 1024, art.qty[2] * 2048, art.qty[3] * 1024);
    return c;
  }

  const shadow = (x, z, w, d) => ({
    mesh: quad([x - w, -0.502, z - d], [x + w, -0.502, z - d], [x + w, -0.502, z + d], [x - w, -0.502, z + d], [0, 1, 0]),
    mode: 4,
    offs: [[0, 0, 0]],
  });

  function loopMesh(l) {
    const A = 80, B = 12;
    return grid(A, B, (i, j) => {
      const a = (i / A) * Math.PI * 2, b = (j / B) * Math.PI * 2;
      const k = l.t * Math.cos(b);
      const z = (l.rz + k) * Math.cos(a);
      return [l.x + (l.rx + k) * Math.sin(a), l.y + l.t * Math.sin(b) - z * l.tilt, z];
    });
  }

  function quad(a, b, c, d, n) {
    return { pos: [...a, ...b, ...c, ...d], nor: [...n, ...n, ...n, ...n], uv: [0, 0, 1, 0, 1, 1, 0, 1], idx: [0, 1, 2, 0, 2, 3] };
  }

  /** Turns a model into a list of parts to draw, plus its size. */
  async function buildScene(m, opts) {
    if (m.kind === "bottle") {
      const [tex, sticker] = await Promise.all([loadImage(m.tex), labelImage(m)]);
      const rad = Math.max(...m.profile);
      const parts = [
        { mesh: bottleMesh(m), mode: 0, img: tex, square: m.square, half: m.half, offs: [[0, 0, 0]] },
        { mesh: labelMesh(m), mode: 3, img: sticker, big: true, offs: [[0, 0, 0]] },
      ];
      if (opts.shadow !== false) parts.push(shadow(0, 0, rad * 1.7, rad * 1.5));
      let w = Math.max(...m.profile) * (m.square ? 1.25 : 1);
      if (m.loop) {
        parts.push({ mesh: loopMesh(m.loop), mode: 2, color: [0.96, 0.77, 0.03], offs: [[0, 0, 0]] });
        w = Math.max(w, Math.abs(m.loop.x) + m.loop.rx);
      }
      return { parts, w, h: 0.5, centre: [0, 0, 0], back: m.square ? Math.PI : -2.73, focus: (m.label.top + m.label.bottom) / 2 };
    }
    const b = await loadModel(m.bottle);
    const [bt, front, side, sticker] = await Promise.all([loadImage(b.tex), loadImage(m.front), loadImage(m.side), labelImage(b)]);
    const X = -1, R = 0.13, Y = -0.5, H = 0.565, F = -0.19, B = -0.55;
    const row = [0, 1, 2, 3, 4].map((i) => [-0.29 + i * 0.29, 0, 0]);
    const kraft = [0.77, 0.6, 0.42];
    return {
      parts: [
        { mesh: bottleMesh(b), mode: 0, img: bt, square: false, half: b.half, offs: row },
        { mesh: labelMesh(b), mode: 3, img: sticker, big: true, offs: row },
        shadow(0, -0.15, 1.25, 0.6),
        { mesh: quad([X, H, F], [R, H, F], [R, Y, F], [X, Y, F], [0, 0, 1]), mode: 1, img: front, offs: [[0, 0, 0]] },
        { mesh: quad([X, H, B], [X, H, F], [X, Y, F], [X, Y, B], [-1, 0, 0]), mode: 1, img: side, offs: [[0, 0, 0]] },
        { mesh: quad([R, H, F], [R, H, B], [R, Y, B], [R, Y, F], [1, 0, 0]), mode: 1, img: side, offs: [[0, 0, 0]] },
        { mesh: quad([R, H, B], [X, H, B], [X, Y, B], [R, Y, B], [0, 0, -1]), mode: 1, img: front, offs: [[0, 0, 0]] },
        { mesh: quad([X, H, B], [R, H, B], [R, H, F], [X, H, F], [0, 1, 0]), mode: 2, color: kraft, offs: [[0, 0, 0]] },
        { mesh: quad([X, Y, F], [R, Y, F], [R, Y, B], [X, Y, B], [0, -1, 0]), mode: 2, color: kraft, offs: [[0, 0, 0]] },
      ],
      yaw: 0.35,
      w: 1.05,
      h: 0.55,
      centre: [0, 0.03, -0.2],
    };
  }

  function supported() {
    try {
      const gl = document.createElement("canvas").getContext("webgl");
      if (!gl) return false;
      const lose = gl.getExtension("WEBGL_lose_context");
      if (lose) lose.loseContext();
      return true;
    } catch (_) {
      return false;
    }
  }

  async function open(box, key, label, opts = {}) {
    const scene = await buildScene(await loadModel(key), opts);
    const canvas = document.createElement("canvas");
    canvas.className = "v3d-canvas";
    canvas.tabIndex = 0;
    canvas.setAttribute("role", "img");
    canvas.setAttribute("aria-label", `${label || "Product"} in 3D. Use the arrow keys to rotate, plus and minus to zoom.`);
    const gl = canvas.getContext("webgl", { antialias: true, alpha: true });
    if (!gl) throw new Error("WebGL unavailable");

    const prog = gl.createProgram();
    [[gl.VERTEX_SHADER, VS], [gl.FRAGMENT_SHADER, FS]].forEach(([type, src]) => {
      const s = gl.createShader(type);
      gl.shaderSource(s, src);
      gl.compileShader(s);
      gl.attachShader(prog, s);
    });
    gl.linkProgram(prog);
    if (!gl.getProgramParameter(prog, gl.LINK_STATUS)) throw new Error("3D shader failed");
    gl.useProgram(prog);
    const U = (n) => gl.getUniformLocation(prog, n);
    const u = {};
    ["uProj", "uRot", "uOff", "uCentre", "uDist", "uTex", "uMode", "uSquare", "uHalf", "uColor"].forEach((n) => (u[n] = U(n)));

    const aniso = gl.getExtension("EXT_texture_filter_anisotropic");
    scene.parts.forEach((p) => {
      p.bufs = [["aPos", p.mesh.pos, 3], ["aNor", p.mesh.nor, 3], ["aUv", p.mesh.uv, 2]].map(([name, data, size]) => {
        const b = gl.createBuffer();
        gl.bindBuffer(gl.ARRAY_BUFFER, b);
        gl.bufferData(gl.ARRAY_BUFFER, new Float32Array(data), gl.STATIC_DRAW);
        return { b, size, loc: gl.getAttribLocation(prog, name) };
      });
      p.ib = gl.createBuffer();
      gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, p.ib);
      gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, new Uint16Array(p.mesh.idx), gl.STATIC_DRAW);
      p.count = p.mesh.idx.length;
      if (p.img) {
        // power-of-two copy so WebGL 1 can use mipmaps
        const c = document.createElement("canvas");
        c.width = p.big ? 2048 : 1024;
        c.height = 1024;
        c.getContext("2d").drawImage(p.img, 0, 0, c.width, c.height);
        p.tex = gl.createTexture();
        gl.bindTexture(gl.TEXTURE_2D, p.tex);
        gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, c);
        gl.generateMipmap(gl.TEXTURE_2D);
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR);
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, p.big ? gl.REPEAT : gl.CLAMP_TO_EDGE);
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
        if (aniso) gl.texParameterf(gl.TEXTURE_2D, aniso.TEXTURE_MAX_ANISOTROPY_EXT, 8);
      }
    });
    canvas.addEventListener("webglcontextlost", (e) => {
      e.preventDefault();
      if (!dead && opts.onLost) opts.onLost();
    });
    gl.enable(gl.DEPTH_TEST);

    const still = window.matchMedia && window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    let yaw = opts.yaw != null ? opts.yaw : scene.yaw || (still ? -0.35 : 0), pitch = opts.pitch != null ? opts.pitch : 0.1, zoom = 1, spin = !still && !opts.still, goal = null, frame = 0, last = 0, dead = false;

    function draw(now) {
      frame = 0;
      if (dead) return;
      const dt = last ? Math.min(now - last, 60) : 0;
      last = now;
      if (spin && !pointers.size) yaw += dt * 0.0006;
      if (goal != null) {
        // glide to the front or back
        const left = goal - yaw;
        yaw = still || Math.abs(left) < 0.005 ? goal : yaw + left * Math.min(1, dt * 0.008);
        if (yaw === goal) goal = null;
      }
      const ratio = Math.min(window.devicePixelRatio || 1, 2);
      const w = Math.round(canvas.clientWidth * ratio), h = Math.round(canvas.clientHeight * ratio);
      if (w && h) {
        if (canvas.width !== w || canvas.height !== h) {
          canvas.width = w;
          canvas.height = h;
        }
        gl.viewport(0, 0, w, h);
        gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
        const f = 1 / Math.tan(0.24), as = w / h, near = 0.1, far = 30;
        const dist = (Math.max(scene.h * f, (scene.w * f) / as) * 1.12 + 0.2) / zoom;
        gl.uniformMatrix4fv(u.uProj, false, [f / as, 0, 0, 0, 0, f, 0, 0, 0, 0, (far + near) / (near - far), -1, 0, 0, (2 * far * near) / (near - far), 0]);
        const cy = Math.cos(yaw), sy = Math.sin(yaw), cp = Math.cos(pitch), sp = Math.sin(pitch);
        gl.uniformMatrix3fv(u.uRot, false, [cy, sp * sy, -cp * sy, 0, cp, sp, sy, -sp * cy, cp * cy]);
        // when zoomed in, move towards the label so it can be read
        const near01 = Math.min((zoom - 1) / 1.2, 1);
        gl.uniform3fv(u.uCentre, [scene.centre[0], scene.centre[1] + near01 * ((scene.focus || 0) - 0), scene.centre[2]]);
        gl.uniform1f(u.uDist, dist);
        scene.parts.forEach((p) => {
          p.bufs.forEach(({ b, size, loc }) => {
            if (loc < 0) return;
            gl.bindBuffer(gl.ARRAY_BUFFER, b);
            gl.enableVertexAttribArray(loc);
            gl.vertexAttribPointer(loc, size, gl.FLOAT, false, 0, 0);
          });
          gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, p.ib);
          if (p.tex) gl.bindTexture(gl.TEXTURE_2D, p.tex);
          gl.uniform1i(u.uMode, p.mode);
          gl.uniform1f(u.uSquare, p.square ? 1 : 0);
          gl.uniform1f(u.uHalf, p.half || 1);
          gl.uniform3fv(u.uColor, p.color || [1, 1, 1]);
          p.offs.forEach((o) => {
            gl.uniform3fv(u.uOff, o);
            gl.drawElements(gl.TRIANGLES, p.count, gl.UNSIGNED_SHORT, 0);
          });
        });
      }
      if (spin || goal != null) request();
    }
    const request = () => {
      if (!frame && !dead) frame = requestAnimationFrame(draw);
    };

    const turn = (dx, dy) => {
      goal = null;
      yaw += dx;
      pitch = Math.max(-0.35, Math.min(0.9, pitch + dy));
      request();
    };
    const zoomBy = (k) => {
      zoom = Math.max(1, Math.min(4, zoom * k));
      request();
    };

    /* ---- Mouse, touch and keyboard ---- */
    const pointers = new Map();
    const gap = () => {
      const [a, b] = [...pointers.values()];
      return Math.hypot(a.x - b.x, a.y - b.y);
    };
    canvas.addEventListener("pointerdown", (e) => {
      try {
        canvas.setPointerCapture(e.pointerId);
      } catch (_) {}
      pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
      setSpin(false);
    });
    canvas.addEventListener("pointermove", (e) => {
      const p = pointers.get(e.pointerId);
      if (!p) return;
      const before = pointers.size === 2 ? gap() : 0;
      const dx = e.clientX - p.x, dy = e.clientY - p.y;
      p.x = e.clientX;
      p.y = e.clientY;
      if (before) zoomBy(gap() / before);
      else turn(dx * 0.01, dy * 0.006);
    });
    ["pointerup", "pointercancel"].forEach((t) => canvas.addEventListener(t, (e) => pointers.delete(e.pointerId)));
    canvas.addEventListener("keydown", (e) => {
      const act = {
        ArrowLeft: () => turn(-0.15, 0), ArrowRight: () => turn(0.15, 0),
        ArrowUp: () => turn(0, -0.08), ArrowDown: () => turn(0, 0.08),
        "+": () => zoomBy(1.2), "=": () => zoomBy(1.2), "-": () => zoomBy(1 / 1.2),
      }[e.key];
      if (!act) return;
      e.preventDefault();
      setSpin(false);
      act();
    });

    const bar = document.createElement("div");
    bar.className = "v3d-bar";
    const button = (text, name, fn) => {
      const b = document.createElement("button");
      b.type = "button";
      b.textContent = text;
      b.setAttribute("aria-label", name);
      b.addEventListener("click", fn);
      bar.appendChild(b);
      return b;
    };
    button("−", "Zoom out", () => zoomBy(1 / 1.25));
    const spinBtn = button("", "", () => setSpin(!spin));
    button("+", "Zoom in", () => zoomBy(1.25));
    const face = (to) => () => {
      setSpin(false);
      const full = Math.PI * 2;
      goal = to + Math.round((yaw - to) / full) * full;
      request();
    };
    button("Front", "Show the front", face(0));
    button("Back", "Show the back", face(scene.back || Math.PI));
    function setSpin(on) {
      spin = on;
      last = 0;
      spinBtn.textContent = on ? "Pause" : "Rotate";
      spinBtn.setAttribute("aria-label", on ? "Pause rotation" : "Rotate automatically");
      request();
    }

    const hint = document.createElement("p");
    hint.className = "v3d-hint";
    hint.textContent = "Drag to rotate";
    const root = document.createElement("div");
    root.className = "v3d";
    root.append(canvas, hint, bar);
    box.appendChild(root);
    const ro = window.ResizeObserver ? new ResizeObserver(request) : null;
    if (ro) ro.observe(canvas);
    setSpin(spin);

    return {
      canvas,
      destroy() {
        dead = true;
        cancelAnimationFrame(frame);
        if (ro) ro.disconnect();
        const lose = gl.getExtension("WEBGL_lose_context");
        if (lose) lose.loseContext();
        root.remove();
      },
    };
  }

  window.VR3D = { open, supported };
})();
