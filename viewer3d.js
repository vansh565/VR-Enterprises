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
  // uMode 0: bottle (photo projected on each face), 1: plain texture, 2: solid colour
  const FS = `
    precision highp float;
    varying vec3 vPos, vNor, vView; varying vec2 vUv;
    uniform sampler2D uTex; uniform int uMode; uniform float uSquare, uHalf; uniform vec3 uColor;
    vec3 face(float x) { return texture2D(uTex, vec2(0.5 + 0.5 * x / uHalf, 0.5 - vPos.y)).rgb; }
    float unroll(float a, float r) { // keeps detail at the sides of round bottles
      float s = abs(a);
      return sign(a) * r * (s < 0.873 ? sin(s) : 0.766 + (s - 0.873) * 0.335);
    }
    void main() {
      vec3 c;
      if (uMode == 0) {
        float r = max(length(vPos.xz), 1e-4);
        vec2 d = vPos.xz / r;
        if (uSquare > 0.5) {
          vec4 w = smoothstep(-0.05, 0.05, vec4(d.y, d.x, -d.y, -d.x) - 0.7071);
          c = (face(vPos.x) * w.x + face(-vPos.z) * w.y + face(-vPos.x) * w.z + face(vPos.z) * w.w) / max(dot(w, vec4(1.0)), 1e-3);
        } else {
          float a = asin(clamp(d.x, -1.0, 1.0));
          float x = unroll(a, r);
          c = mix(face(-x), face(x), smoothstep(-0.12, 0.12, d.y));
        }
      } else if (uMode == 1) c = texture2D(uTex, vUv).rgb;
      else c = uColor;
      vec3 n = normalize(vNor), v = normalize(-vView);
      float diff = max(dot(n, normalize(vec3(-0.35, 0.5, 0.85))), 0.0);
      float gloss = uMode == 1 ? 0.04 : 0.28;
      float spec = pow(max(dot(n, normalize(normalize(vec3(-0.6, 0.45, 0.7)) + v)), 0.0), 48.0);
      gl_FragColor = vec4(c * (0.72 + 0.36 * diff) + spec * gloss, 1.0);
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
  async function buildScene(m) {
    if (m.kind === "bottle") {
      const parts = [{ mesh: bottleMesh(m), mode: 0, img: await loadImage(m.tex), square: m.square, half: m.half, offs: [[0, 0, 0]] }];
      let w = Math.max(...m.profile) * (m.square ? 1.25 : 1);
      if (m.loop) {
        parts.push({ mesh: loopMesh(m.loop), mode: 2, color: [0.96, 0.77, 0.03], offs: [[0, 0, 0]] });
        w = Math.max(w, Math.abs(m.loop.x) + m.loop.rx);
      }
      return { parts, w, h: 0.5, centre: [0, 0, 0] };
    }
    const b = await loadModel(m.bottle);
    const [bt, front, side] = await Promise.all([b.tex, m.front, m.side].map(loadImage));
    const X = -1, R = 0.13, Y = -0.5, H = 0.565, F = -0.19, B = -0.55;
    const kraft = [0.77, 0.6, 0.42];
    return {
      parts: [
        { mesh: bottleMesh(b), mode: 0, img: bt, square: false, half: b.half, offs: [0, 1, 2, 3, 4].map((i) => [-0.29 + i * 0.29, 0, 0]) },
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

  async function open(box, key, label) {
    const scene = await buildScene(await loadModel(key));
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
        c.width = 1024;
        c.height = 1024;
        c.getContext("2d").drawImage(p.img, 0, 0, 1024, 1024);
        p.tex = gl.createTexture();
        gl.bindTexture(gl.TEXTURE_2D, p.tex);
        gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, c);
        gl.generateMipmap(gl.TEXTURE_2D);
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR);
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
        if (aniso) gl.texParameterf(gl.TEXTURE_2D, aniso.TEXTURE_MAX_ANISOTROPY_EXT, 4);
      }
    });
    gl.enable(gl.DEPTH_TEST);

    const still = window.matchMedia && window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    let yaw = scene.yaw || (still ? -0.35 : 0), pitch = 0.1, zoom = 1, spin = !still, frame = 0, last = 0, dead = false;

    function draw(now) {
      frame = 0;
      if (dead) return;
      const dt = last ? Math.min(now - last, 60) : 0;
      last = now;
      if (spin && !pointers.size) yaw += dt * 0.0006;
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
        gl.uniform3fv(u.uCentre, scene.centre);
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
      if (spin) request();
    }
    const request = () => {
      if (!frame && !dead) frame = requestAnimationFrame(draw);
    };

    const turn = (dx, dy) => {
      yaw += dx;
      pitch = Math.max(-0.35, Math.min(0.9, pitch + dy));
      request();
    };
    const zoomBy = (k) => {
      zoom = Math.max(1, Math.min(3, zoom * k));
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
