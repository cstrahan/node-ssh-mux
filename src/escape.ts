const ALLOWED = /^[a-zA-Z0-9\-_=/,.+]+$/;

export function shellEscape(s: string): string {
  if (s.length > 0 && ALLOWED.test(s)) {
    return s;
  }

  let escaped = "'";
  for (const ch of s) {
    if (ch === "'" || ch === '!') {
      escaped += "'\\" + ch + "'";
    } else {
      escaped += ch;
    }
  }
  escaped += "'";
  return escaped;
}
