/** modules that exist in the code but are switched off in the screens for now */
export const MODULES = {
  shortLinksMenu: false, // the Short links & QR menu entry (the page itself still opens from order and user pages)
  publicShop: true, // the website shop (/shop, product pages, checkout) and every link to it
  inventory: false, // stock, stock movements, purchases and printing vendors
  courierSync: false, // the Sync courier button on the Orders page
  nfcOrders: false, // customers ordering NFC cards from their dashboard (the NFC orders page, its menu entry and the NFC cards plan switch)
  organisation: true, // companies with their own users, roles and permissions
};
