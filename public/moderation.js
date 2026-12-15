// What people may post. Shared by the page (instant feedback) and the server (the real check).
// Chat stays anonymous and on-platform: no links, handles, emails or phone numbers.
// Drops and spaces may carry ONE web link in their link field, checked by okLink().

const LINK = /(https?:\/\/|www\.)/i;
const DOMAIN = /\b[a-z0-9-]{2,}\.(com|net|org|io|gg|me|co|app|xyz|ly|tv|link|site|online|info|biz|us|uk|ru|cn|in|de|fr|br|to|cc|ai|dev|lol|fun|club|live|shop|store|page|bio)\b/i;
const EMAIL = /[^\s@]+@[^\s@]+\.[a-z]{2,}/i;
const HANDLE = /(^|\s)@[a-z0-9_.]{2,}/i;
// Short forms (ig, sc, of...) are also everyday words, so they only count right before a handle-style mark.
const SOCIAL = /\b(snap|snapchat|insta|instagram|telegram|whatsapp|kik|discord|tiktok|onlyfans|cashapp|venmo|zelle|paypal)\s*(:|-|is\b|me\b|@|=)|\b(sc|ig|tg|wa)\s*(:|is\b|@|=)|\bof\s*(:|@|=)/i;
const PHONE = /\d[\d\s().+-]{5,}\d/;

// Sexual content is not allowed anywhere on DRIP DROP (it is a public, all-places app).
const SEXUAL = /\b(nudes?|nsfw|porn\w*|sext\w*|horny|blowjob|handjob|cumming|dick ?pics?|send pics|naked pics|onlyfans|escorts?|hookups? tonight|sugar daddy|sugar baby)\b/i;
// Anything sexual next to a young age is blocked outright.
const YOUNG = /\b(1[0-7]|[1-9])\s*(yo|y\/o|yrs?|years?\s*old|f|m)\b|\b(underage|minor|jailbait|teen girl|teen boy|schoolgirl|schoolboy)\b/i;
const SEXY = /\b(sex\w*|nude\w*|naked|hot|sexy|kiss\w*|date|dating|hook ?up|dm me|meet up|private|pics?|body)\b/i;
// The worst slurs and threats. Matching is loose on repeated letters and simple swaps.
const SLURS = /\b(n+[i1!|]+g{2,}[e3]*r+s?|n+[i1!|]+g{2,}[a@]+s?|f+[a@]+g+(o+t+)?s?|k+[i1]+k+e+s?|sp[i1]c+s?|ch[i1]nks?|tr[a@]nn(y|ies)|r[e3]t[a@]rds?|wetbacks?|g[o0]{2}ks?|coons?)\b/i;
const THREAT = /\b(kys|kill (yo)?urself|i('ll| will) (kill|shoot|stab|find) (you|u)|bomb threat)\b/i;

/** Why a piece of text can't be posted, or null if it's fine. */
export function checkText(text, { allowLink = false } = {}) {
  const t = String(text || '');
  if (!allowLink && (LINK.test(t) || DOMAIN.test(t))) return "Links aren't allowed here.";
  if (!allowLink && EMAIL.test(t)) return 'No emails. Keep it anonymous.';
  if (!allowLink && HANDLE.test(t)) return 'No @handles. Keep it anonymous.';
  if (!allowLink && SOCIAL.test(t)) return 'No socials or payment handles. Keep it on DRIP DROP.';
  if (PHONE.test(t) && t.replace(/\D/g, '').length >= 7) return 'No phone numbers.';
  if (YOUNG.test(t) && (SEXY.test(t) || SEXUAL.test(t))) return 'Not allowed.';
  if (SEXUAL.test(t)) return 'Keep it clean. This is a public space.';
  if (SLURS.test(t)) return "Let's keep it respectful.";
  if (THREAT.test(t)) return 'No threats.';
  return null;
}

/** A link a drop or space may carry: https only, a real host, nothing hidden in it. */
export function okLink(u) {
  if (typeof u !== 'string' || !u) return '';
  u = u.trim().replace(/^http:\/\//i, 'https://');
  if (!/^https:\/\//i.test(u)) u = 'https://' + u.replace(/^\/+/, '');
  let x;
  try { x = new URL(u); } catch { return ''; }
  if (x.protocol !== 'https:' || x.username || x.password || x.port) return '';
  if (!/^[a-z0-9.-]+\.[a-z]{2,}$/i.test(x.hostname) || /^\d+\.\d+\.\d+\.\d+$/.test(x.hostname)) return '';
  const s = x.toString();
  return s.length <= 300 ? s : '';
}

/** Text from other sites (posts we show) only needs the content checks, not the anonymity ones. */
export function badContent(text) {
  const t = String(text || '');
  return SEXUAL.test(t) || SLURS.test(t) || THREAT.test(t) || (YOUNG.test(t) && SEXY.test(t));
}
