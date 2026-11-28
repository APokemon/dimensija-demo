// Share links: the whole design is packed into the link itself (#d=...), compressed,
// so no server or account is needed. Opening the link loads the design.

const b64url = (bytes) => {
  let s = '';
  for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(s).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
};
const unb64url = (str) => {
  const s = atob(str.replace(/-/g, '+').replace(/_/g, '/'));
  const out = new Uint8Array(s.length);
  for (let i = 0; i < s.length; i++) out[i] = s.charCodeAt(i);
  return out;
};

async function pipe(bytes, stream) {
  const out = new Blob([bytes]).stream().pipeThrough(stream);
  return new Uint8Array(await new Response(out).arrayBuffer());
}

export async function encodeDesign(design) {
  const json = new TextEncoder().encode(JSON.stringify(design));
  if (typeof CompressionStream === 'function') return 'z' + b64url(await pipe(json, new CompressionStream('deflate-raw')));
  return 'j' + b64url(json);
}

export async function decodeDesign(code) {
  try {
    const kind = code[0], bytes = unb64url(code.slice(1));
    const raw = kind === 'z' ? await pipe(bytes, new DecompressionStream('deflate-raw')) : bytes;
    const d = JSON.parse(new TextDecoder().decode(raw));
    return d && d.schema === 1 ? d : null;
  } catch {
    return null;
  }
}

// The address to share. Inside the e-dimensija.lv page (opened with ?back=1) the link points to
// the page with the designer tab, which passes the design on to the designer.
export async function shareLink(design) {
  const code = await encodeDesign(design);
  const inSite = new URLSearchParams(location.search).get('back');
  // Relative to the app's own address, so it also works when the site sits under a sub-path.
  const base = inSite ? new URL('../dizainers/', location.href).href : `${location.origin}${location.pathname}`;
  return `${base}#d=${code}`;
}

export function designCodeFromHash() {
  const m = /[#&]d=([A-Za-z0-9_-]+)/.exec(location.hash);
  return m ? m[1] : null;
}
