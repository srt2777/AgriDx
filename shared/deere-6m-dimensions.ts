// Measurements from the existing, identified Chinese operator manuals.
// These are exhibit references, separate from the indexed knowledge count.
// The model and the local assistant must refer to the same print and page.
const viewer = 'https://techinfo-omview.apps-prod-vpn.us.e06.c01.johndeerecloud.com/omview/';

export const sixM = {
  h1: {
    model: '6M-2104', book: 'OMAL235255 H1', source: 'SRC-JD-6M-OMAL235255-H1-CN',
    sha256: '8fdeab9863486a1cb3ed2bd2646ca26a1dcc8b7887297215abed27f0ffe617df',
    href: viewer + 'omal235255', print: '145-1', page: 123, length: 5450, wheelbase: 2685,
  },
  g4: {
    model: '6M-2104(G4)', book: 'OMAL249104 15SEP2026', source: 'SRC-JD-6M-OMAL249104-100001-CN',
    sha256: '5c44232b52bc86d33b489abcae9e0ec7b6e36fa5fc840c8580ac0bdf4d1c13b0',
    href: viewer + 'omal249104', print: '500A-1', page: 310, length: 5580, wheelbase: 2800,
    // MR47 exhibit, 540/65R30 front and 650/65R42 rear. The drawing
    // shows the lower end of the listed width range for this combination.
    minimumSerial: 100001, roof: 3050, singleWidth: [2806, 3540],
  },
} as const;

export const dimensionBooks = Object.values(sixM);
export function dimensionCitation(book: (typeof dimensionBooks)[number]) {
  return book.book + ' · ' + book.print + '（PDF 第 ' + book.page + ' 页）';
}
