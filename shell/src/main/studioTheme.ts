/**
 * Johnny 5 look for the built-in Humanoit editor: cool graphite panels and
 * a blue accent instead of Humanoit's warm palette, and our name in the
 * top bar (with a "powered by Humanoit" credit). Applied by the Studio
 * preload, so the editor's own code is untouched.
 */
export const STUDIO_THEME_CSS = `
html:root{
  --pg-app:#121419;--pg-panel:#181b21;--pg-panel-2:#1d2128;--pg-raised:#20242c;--pg-sunken:#0f1115;
  --pg-active:#272c36;--pg-hover:#252a33;--pg-border:#272b33;--pg-border-2:#30353f;--pg-border-3:#3c4350;
  --pg-text:#e8eaee;--pg-text-2:#a2a9b5;--pg-text-3:#737b88;--pg-text-4:#59606b;
  --pg-accent:#2f6fed;--pg-accent-2:#5b8ff5;--pg-blue:#5b8ff5;
  --pg-interface-font:"Segoe UI Variable Text","Segoe UI",system-ui,sans-serif;
  --pg-logo-font:"Segoe UI Variable Display","Segoe UI",system-ui,sans-serif;
  --text:#d5d9e0;--faint:#8a919c;--hair:#262a31;--soft:#1e2b45;--strong:#9dbcff;
}
html body{background:var(--pg-app)}
.pg-app-tabs{background:linear-gradient(180deg,#1b1f26 0%,#161920 100%)!important}
button.primary,.hw-compose-send,.bal-actions .primary{color:#fff!important}
.pg-brand-name{font-weight:600!important;letter-spacing:.02em!important;font-size:14px!important}
.j5-credit{margin-left:10px;color:var(--pg-text-3);font:500 11px/1 var(--pg-interface-font);white-space:nowrap}
.j5-credit a{color:inherit}
`;

/** Johnny 5 tray face as an SVG data URL, for the editor's logo slot. */
export const STUDIO_LOGO =
  'data:image/svg+xml,' +
  encodeURIComponent(
    '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24"><circle cx="12" cy="12" r="11" fill="#2563eb"/>' +
      '<circle cx="8.6" cy="9.6" r="2" fill="#fff"/><circle cx="15.4" cy="9.6" r="2" fill="#fff"/>' +
      '<path d="M7.6 14.2c1.2 1.9 2.7 2.8 4.4 2.8s3.2-.9 4.4-2.8" stroke="#fff" stroke-width="1.7" fill="none" stroke-linecap="round"/></svg>',
  );

export const STUDIO_NAME = 'Johnny 5 Studio';

/** "Petite 01 · Humanoit Editor" -> "Petite 01 · Johnny 5 Studio". */
export function studioTitle(title: string): string {
  return title.replace(/Humanoit Editor/g, STUDIO_NAME);
}
