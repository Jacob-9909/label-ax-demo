/** Country of origin with its flag. Names are matched in Korean and English, plus common aliases. */
const flagUrls = import.meta.glob<string>('/node_modules/flag-icons/flags/4x3/*.svg', { eager: true, query: '?url&no-inline', import: 'default' });

const flags = new Map<string, string>();
for (const [path, url] of Object.entries(flagUrls)) {
  const code = path.slice(path.lastIndexOf('/') + 1, -4).toUpperCase();
  if (code.length === 2) flags.set(code, url);
}

const countryKey = (value: string) => value.replace(/\s/g, '').toUpperCase();
const byName = new Map<string, string>();
for (const locale of ['ko', 'en']) {
  const names = new Intl.DisplayNames(locale, { type: 'region' });
  for (const code of flags.keys()) {
    let name: string | undefined;
    try { name = names.of(code); } catch { name = undefined; }
    byName.set(countryKey(code), code);
    if (name && name !== code) byName.set(countryKey(name), code);
  }
}
for (const [name, code] of Object.entries({
  한국: 'KR', 대한민국: 'KR', KOREA: 'KR', REPUBLICOFKOREA: 'KR', 중화인민공화국: 'CN', PRC: 'CN',
  UK: 'GB', 대만: 'TW', 튀르키예: 'TR', 터키: 'TR',
})) byName.set(name, code);

export function flagFor(origin: string) {
  const code = byName.get(countryKey(origin));
  return code ? flags.get(code) : undefined;
}

export function Origin({ value }: { value: string }) {
  const flag = value ? flagFor(value) : undefined;
  return (
    <span className="origin">
      {flag && <img className="origin-flag" src={flag} alt="" width={20} height={15} loading="lazy" />}
      {value || <span className="text-subtle">미입력</span>}
    </span>
  );
}
