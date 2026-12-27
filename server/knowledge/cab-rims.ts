// Cab and open-station books reuse tyre numbers and even position codes.
// Keep frame ID and engine row tied to the cover and its vehicle table.
export const cabRimBook = /^OMAL243(?:692|722|731|767|791|816|842|877)$/;

export function cabRimEdition(book: string) {
  if (!cabRimBook.test(book)) return;
  const issue = book === 'OMAL243842' ? '30JUN2026' : book === 'OMAL243877' ? '03JUL2026' : '10JUL2026';
  const market = /(?:731|816)$/.test(book) ? 'NA' : 'EU';
  return { issue, market, year: book === 'OMAL243791' ? 'MY27' : 'MY25' };
}

const mc = ['95', '105', '115', '125'];
const mx = ['110', '125', '130', '140', '150'];
const mw = ['145', '155', '165', '185'];

export function cabRimModel(book: string, model: string) {
  const series = /^6M(H?)(\d{2,3})$/.exec(model.toUpperCase().replace(/\s+/g, ''));
  if (!series || !cabRimBook.test(book)) return;
  const [, high, size] = series;
  const family = (frame: string, variants: string) => ({
    frame, key: high ? '6mh155' : frame.slice(0, 2).toLowerCase(),
    engines: [...variants].map(code => (/^M[CX]/.test(frame) ? '4045' : '6068') + code),
  });
  if (high && (size !== '155' || !/(?:842|877)$/.test(book))) return;
  if (/(?:692|722|731)$/.test(book)) {
    if (mc.includes(size)) return family('MC' + (mc.indexOf(size) + 1) + '7', 'U');
    return;
  }
  if (/(?:767|791|816)$/.test(book)) {
    const index = mx.indexOf(size);
    const exportBook = book === 'OMAL243791';
    if (index < 0 || index < 2 && !exportBook) return;
    const engines = index < 2 ? 'G' : index < 4 && exportBook ? 'UL' : 'U';
    return family('MX' + (index + 1) + '7', engines);
  }
  const limited = book === 'OMAL243842';
  if (mw.includes(size)) return family('MW' + (mw.indexOf(size) + 1) + '7',
    !limited && size === '155' ? 'ULG' : 'U');
  if (!limited) {
    if (size === '140') return family('MM17', 'G');
    if (size === '175') return family('MR37', 'G');
    if (size === '195') return family('MR47', 'G');
  }
  if (size === '180' || size === '200') return family(size === '180' ? 'MR37' : 'MR47', limited ? 'U' : 'UL');
  if (size === '220') return family('MR57', limited ? 'U' : 'ULGB');
  if (size === '240') return family('MR67', 'U');
}
