(() => {
  /* Keys must match QR_THEMES in app.py. Finder "pupils" stay dark so scanners lock on. */
  const THEMES = {
    classic: { fg: "#000000", bg: "#ffffff", eye: "#000000", pupil: "#000000", modules: "square", eyes: "square" },
    soft: { fg: "#1c1f26", bg: "#ffffff", eye: "#1c1f26", pupil: "#1c1f26", modules: "dot", eyes: "round" },
    pumpkin: { fg: "#2a1000", bg: "#ff9a2e", eye: "#2a1000", pupil: "#2a1000", modules: "rounded", eyes: "round", icon: "pumpkin" },
    ghost: { fg: "#1b2340", bg: "#f4fbff", eye: "#1b2340", pupil: "#2a3a8c", modules: "dot", eyes: "circle", icon: "ghost" },
    blood: { fg: "#5e000e", bg: "#f3ead8", eye: "#7a0012", pupil: "#8a0014", modules: "rounded", eyes: "round" },
    witch: { fg: "#2b0a4d", bg: "#c9ff72", eye: "#2b0a4d", pupil: "#4a128a", modules: "dot", eyes: "circle", icon: "hat" },
    neon: { fg: "#000000", bg: "#ffffff", eye: "#000000", pupil: "#064d00", modules: "square", eyes: "square" },
    bats: { fg: "#120d1a", bg: "#e9e6ef", eye: "#120d1a", pupil: "#120d1a", modules: "rounded", eyes: "round", icon: "bat" },
    santa: { fg: "#2a0f0f", bg: "#fff4e6", eye: "#2a0f0f", pupil: "#b00020", modules: "rounded", eyes: "round", icon: "santa" },
    holly: { fg: "#0f3d22", bg: "#f4fbf4", eye: "#0f3d22", pupil: "#b00020", modules: "dot", eyes: "circle", icon: "holly" },
    candy: { fg: "#2a1414", bg: "#fff9f5", eye: "#c0102a", pupil: "#2a1414", modules: "rounded", eyes: "round", icon: "candy" },
    snowman: { fg: "#16324a", bg: "#eef8ff", eye: "#16324a", pupil: "#1d6fa5", modules: "dot", eyes: "round", icon: "snowman" },
    tree: { fg: "#0b3d22", bg: "#fffdf5", eye: "#0b3d22", pupil: "#b00020", modules: "rounded", eyes: "circle", icon: "tree" },
    gold: { fg: "#4a3200", bg: "#fff8e1", eye: "#8a6500", pupil: "#4a3200", modules: "dot", eyes: "circle", icon: "bauble" },
  };

  const EYE_RADII = { square: [0, 0, 0], round: [1.6, 1.1, 0.8], circle: [3.5, 2.5, 1.5] };

  /* Icons drawn in a 0..1 box: fg silhouette with bg-coloured details, plus the
     theme's own accent colour. */
  const HOLLY_LEAF =
    "M0 0C-6 -4 -14 -6 -13 -12C-8 -12 -6 -14 -7 -18C-12 -19 -15 -23 -12 -27C-8 -26 -5 -27 -5 -31C-7 -35 -4 -40 0 -40C4 -40 7 -35 5 -31C5 -27 8 -26 12 -27C15 -23 12 -19 7 -18C6 -14 8 -12 13 -12C14 -6 6 -4 0 0Z";
  const ICONS = {
    pumpkin: (t) => `
      <rect x=".45" y=".08" width=".1" height=".18" rx=".03" fill="${t.fg}"/>
      <ellipse cx=".5" cy=".57" rx=".45" ry=".36" fill="${t.fg}"/>
      <path fill="${t.bg}" d="M.27 .52L.37 .38L.44 .53ZM.73 .52L.63 .38L.56 .53Z"/>
      <path fill="${t.bg}" d="M.24 .63Q.5 .88 .76 .63L.66 .67L.6 .61L.54 .69L.46 .61L.4 .69L.34 .63Z"/>`,
    ghost: (t) => `
      <path fill="${t.fg}" d="M.2 .92V.46A.3 .3 0 0 1 .8 .46V.92L.7 .82L.6 .92L.5 .82L.4 .92L.3 .82Z"/>
      <ellipse cx=".4" cy=".46" rx=".06" ry=".09" fill="${t.bg}"/>
      <ellipse cx=".6" cy=".46" rx=".06" ry=".09" fill="${t.bg}"/>
      <ellipse cx=".5" cy=".64" rx=".05" ry=".07" fill="${t.bg}"/>`,
    hat: (t) => `
      <path fill="${t.fg}" d="M.56 .06Q.42 .3 .32 .62L.08 .7Q.5 .9 .92 .7L.68 .62Q.62 .36 .56 .06Z"/>
      <path fill="${t.bg}" d="M.31 .6Q.5 .68 .69 .6L.67 .52Q.5 .58 .33 .52Z"/>`,
    bat: (t) => `
      <path fill="${t.fg}" transform="translate(0 .25) scale(.015625)" d="M32 10C30 6 28 6 27 9C24 6 18 4 12 6C15 8 16 11 15 14C11 12 5 12 0 16C6 17 10 20 12 24C15 21 20 21 23 23C25 20 28 19 32 22C36 19 39 20 41 23C44 21 49 21 52 24C54 20 58 17 64 16C59 12 53 12 49 14C48 11 49 8 52 6C46 4 40 6 37 9C36 6 34 6 32 10Z"/>`,
    santa: (t) => `
      <path fill="${t.pupil}" d="M.12 .7Q.2 .34 .5 .24Q.78 .16 .88 .07Q.8 .4 .64 .56Q.56 .64 .58 .7Z"/>
      <circle cx=".88" cy=".07" r=".085" fill="${t.bg}" stroke="${t.fg}" stroke-width=".03"/>
      <rect x=".06" y=".66" width=".58" height=".2" rx=".1" fill="${t.bg}" stroke="${t.fg}" stroke-width=".03"/>`,
    holly: (t) => `
      <path fill="${t.fg}" d="${HOLLY_LEAF}" transform="translate(.47 .64) rotate(-50) scale(.0165)"/>
      <path fill="${t.fg}" d="${HOLLY_LEAF}" transform="translate(.53 .64) rotate(50) scale(.0165)"/>
      <circle cx=".5" cy=".74" r=".07" fill="${t.pupil}"/><circle cx=".4" cy=".82" r=".065" fill="${t.pupil}"/><circle cx=".6" cy=".82" r=".065" fill="${t.pupil}"/>
      <circle cx=".48" cy=".72" r=".02" fill="${t.bg}"/>`,
    candy: (t) => `
      <path fill="none" stroke="${t.eye}" stroke-width=".14" stroke-linecap="round" d="M.34 .9V.36A.18 .18 0 0 1 .7 .36V.48"/>
      <path fill="none" stroke="${t.bg}" stroke-width=".14" stroke-dasharray=".055 .11" d="M.34 .9V.36A.18 .18 0 0 1 .7 .36V.48"/>`,
    snowman: (t) => `
      <circle cx=".5" cy=".76" r=".23" fill="${t.fg}"/><circle cx=".5" cy=".4" r=".17" fill="${t.fg}"/>
      <rect x=".36" y=".18" width=".28" height=".06" rx=".02" fill="${t.fg}"/><rect x=".41" y=".03" width=".18" height=".16" rx=".03" fill="${t.fg}"/>
      <rect x=".41" y=".14" width=".18" height=".05" fill="${t.pupil}"/>
      <circle cx=".44" cy=".37" r=".022" fill="${t.bg}"/><circle cx=".56" cy=".37" r=".022" fill="${t.bg}"/>
      <path d="M.5 .41L.63 .44L.5 .47Z" fill="${t.bg}"/>
      <circle cx=".5" cy=".68" r=".022" fill="${t.bg}"/><circle cx=".5" cy=".79" r=".022" fill="${t.bg}"/>`,
    tree: (t) => `
      <rect x=".45" y=".86" width=".1" height=".1" fill="${t.fg}"/>
      <path fill="${t.fg}" d="M.5 .1L.7 .36L.62 .36L.82 .62L.72 .62L.92 .88L.08 .88L.28 .62L.18 .62L.38 .36L.3 .36Z"/>
      <circle cx=".4" cy=".56" r=".03" fill="${t.pupil}"/><circle cx=".6" cy=".76" r=".03" fill="${t.pupil}"/><circle cx=".5" cy=".3" r=".03" fill="${t.pupil}"/>
      <path fill="${t.pupil}" d="M.5 0L.53 .07L.6 .1L.53 .13L.5 .2L.47 .13L.4 .1L.47 .07Z"/>`,
    bauble: (t) => `
      <circle cx=".5" cy=".58" r=".34" fill="${t.eye}"/>
      <rect x=".43" y=".15" width=".14" height=".11" rx=".02" fill="${t.fg}"/>
      <path d="M.5 .15V.05" stroke="${t.fg}" stroke-width=".035" fill="none"/>
      <ellipse cx=".38" cy=".46" rx=".07" ry=".11" fill="${t.bg}" opacity=".55" transform="rotate(-30 .38 .46)"/>
      <path d="M.3 .64Q.5 .74 .7 .64" stroke="${t.bg}" stroke-width=".025" fill="none" opacity=".6"/>`,
  };

  function buildSvg(text, themeName) {
    const t = THEMES[themeName] || THEMES.classic;
    const qr = qrcode(0, "H");
    qr.addData(text);
    qr.make();
    const n = qr.getModuleCount();
    const quiet = 0;
    const size = n + quiet * 2;

    const eyeOrigins = [[0, 0], [0, n - 7], [n - 7, 0]];
    const inEye = (r, c) => eyeOrigins.some(([er, ec]) => r >= er && r < er + 7 && c >= ec && c < ec + 7);

    // Clear a centred square for the icon; level-H error correction absorbs the loss
    let icon = null;
    if (t.icon) {
      let k = Math.round(n * 0.22);
      if ((n - k) % 2) k += 1;
      icon = { start: (n - k) / 2, k };
    }
    const inIcon = (r, c) =>
      icon && r >= icon.start && r < icon.start + icon.k && c >= icon.start && c < icon.start + icon.k;

    let modules = "";
    for (let r = 0; r < n; r++) {
      let run = -1;
      for (let c = 0; c <= n; c++) {
        const dark = c < n && qr.isDark(r, c) && !inEye(r, c) && !inIcon(r, c);
        const x = c + quiet;
        const y = r + quiet;
        if (t.modules === "square") {
          // merge horizontal runs into one rect to keep the SVG small
          if (dark && run < 0) run = x;
          if (!dark && run >= 0) {
            modules += `<rect x="${run}" y="${y}" width="${x - run}" height="1.02"/>`;
            run = -1;
          }
        } else if (dark && t.modules === "dot") {
          modules += `<circle cx="${x + 0.5}" cy="${y + 0.5}" r=".46"/>`;
        } else if (dark) {
          modules += `<rect x="${x + 0.06}" y="${y + 0.06}" width=".88" height=".88" rx=".3"/>`;
        }
      }
    }

    const [ro, ri, rp] = EYE_RADII[t.eyes] || EYE_RADII.square;
    const eyes = eyeOrigins
      .map(([er, ec]) => {
        const x = ec + quiet;
        const y = er + quiet;
        return `<rect x="${x}" y="${y}" width="7" height="7" rx="${ro}" fill="${t.eye}"/>
          <rect x="${x + 1}" y="${y + 1}" width="5" height="5" rx="${ri}" fill="${t.bg}"/>
          <rect x="${x + 2}" y="${y + 2}" width="3" height="3" rx="${rp}" fill="${t.pupil}"/>`;
      })
      .join("");

    let iconSvg = "";
    if (icon) {
      const x = icon.start + quiet;
      const pad = icon.k * 0.12;
      iconSvg = `<rect x="${x}" y="${x}" width="${icon.k}" height="${icon.k}" rx="${icon.k * 0.22}" fill="${t.bg}"/>
        <g transform="translate(${x + pad} ${x + pad}) scale(${icon.k - pad * 2})">${ICONS[t.icon](t)}</g>`;
    }

    const rendering = t.modules === "square" ? "crispEdges" : "geometricPrecision";
    return `<svg viewBox="0 0 ${size} ${size}" shape-rendering="${rendering}" role="img" aria-label="QR code">
      <rect width="${size}" height="${size}" fill="${t.bg}"/>
      <g fill="${t.fg}">${modules}</g>${eyes}${iconSvg}</svg>`;
  }

  /** Fill container with a themed QR card linking to url. */
  function render(container, { url, theme, label }) {
    const name = THEMES[theme] ? theme : "classic";
    container.classList.add("qr-card");
    container.classList.forEach((cls) => {
      if (cls.startsWith("qr-theme-")) container.classList.remove(cls);
    });
    container.classList.add(`qr-theme-${name}`);
    container.innerHTML = `<div class="qr-code">${buildSvg(url, name)}</div>`;
    if (label) {
      const caption = document.createElement("div");
      caption.className = "qr-label";
      caption.textContent = label;
      container.appendChild(caption);
    }
  }

  window.SlideshowQR = { themes: Object.keys(THEMES), render };
})();
