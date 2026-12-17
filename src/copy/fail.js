/* Failure copy, by error code. Two rules hold throughout:

   1. Nothing here may name a DISCOM the upload could not have come from.
      These screens are shown BEFORE we know which state the bill is from
      (or precisely because we could not tell), so "download it again from
      mahadiscom.in" is wrong advice for the Madhya Pradesh customer who
      is reading it. Name the supported states only where the message is
      genuinely about which states we support.
   2. Say what we could not do and what the customer should do next —
      never imply the bill itself is wrong. In almost every case so far
      the bill was fine and our assumptions were too narrow. */
const FAIL_COPY={
  NO_PDFJS:['We couldn\'t start the bill reader','The bill reader didn\'t load. Check your connection and try again.'],
  NOT_A_PDF:['This looks like a photo, not a PDF','We can read the PDF your electricity company emails you, or the one you download from its website. Photos and screenshots need a person to look at them.'],
  NO_TEXT:['This PDF is a scan, not a bill file','It has no readable text inside — it\'s a picture of a bill. Send us the original PDF from your electricity company if you have it, or we\'ll read this one for you.'],
  SCANNED_PHOTO:['This looks like a bill photographed through a scanning app','Scanning apps read the text with their own character recognition, which can misread digits and labels — not reliable enough for us to trust automatically. Send us the original PDF your electricity company sent you and we\'ll read it directly.'],

  /* ---- Maharashtra ---- */
  NOT_MSEDCL:['We couldn\'t tell which electricity company this bill is from','Right now we read Maharashtra (MSEDCL), Madhya Pradesh (MPCZ, MPEZ, MPWZ), Jaipur (JVVNL), Kanpur (KESCO) and Lucknow (MVVNL) residential solar bills. We\'re adding more states.'],
  NOT_RESIDENTIAL:['This looks like a commercial or industrial connection','Right now we only read Residential (LT-I) bills. Commercial and industrial tariffs work differently — send it to us and we\'ll take a look.'],
  NO_SOLAR_BLOCK:['We couldn\'t find the solar section on this bill','This may be a bill from before your solar was added to your electricity company\'s billing, or a different bill format.'],
  NO_METER_TABLE:['We couldn\'t find the meter readings','The import and export rows aren\'t where we expect them on this bill.'],
  NO_FAC_TABLE:["We couldn’t find the fuel adjustment rates","The fuel adjustment table sits directly below the energy slab rows on your bill, and it isn’t there. Send it to us and we’ll read it by hand."],
  NO_CLOSURE:['The numbers on this bill don\'t add up the way we expect','We rebuild every bill from scratch and check our total against the one printed on it. This one didn\'t match, so we\'d rather a person looked at it.'],

  /* ---- Madhya Pradesh ----
     NOT_MP never reaches the customer on its own: parsers/index.js keeps
     the more specific failure when one parser claimed the bill. It is
     here so the screen is never blank if that changes. */
  NOT_MP:['We couldn\'t tell which electricity company this bill is from','Right now we read Maharashtra (MSEDCL), Madhya Pradesh (MPCZ, MPEZ, MPWZ), Jaipur (JVVNL), Kanpur (KESCO) and Lucknow (MVVNL) residential solar bills. We\'re adding more states.'],
  MP_OLD_TEMPLATE:['This is an older Madhya Pradesh bill format','Your electricity company changed its bill layout, and we can only read the current one. Download the latest bill from the MP portal and send us that.'],
  MP_NOT_RESIDENTIAL:['This looks like a commercial or industrial connection','Right now we only read Residential (LT-I) bills. Commercial and industrial tariffs work differently — send it to us and we\'ll take a look.'],
  MP_NO_MONTH:['We couldn\'t find the bill month','The "BILL MONTH" line isn\'t where we expect it. This may be a different bill format — send it to us and we\'ll take a look.'],
  MP_NOT_SOLAR:['This bill has no solar meter on it','It shows a single meter reading rather than the separate import and export rows a solar connection has. If your solar is installed, it may not be registered on this connection yet — we can check that for you.'],
  MP_NO_READING_TABLE:['We couldn\'t find the meter reading table','The reading columns aren\'t where we expect them on this bill. Send it to us and we\'ll read it by hand.'],
  MP_NO_NET_UNITS:['We couldn\'t find the units you were billed for','The net consumption figure isn\'t where we expect it on this bill.'],
  MP_NO_CHARGE_BLOCK:['We couldn\'t find the charge breakdown','The "DETAILED BILL BREAKUP" section isn\'t where we expect it on this bill.'],
  MP_NO_CLOSURE:['The numbers on this bill don\'t add up the way we expect','Your bill prints its own breakdown and its own formula, and we check both against the total. They didn\'t agree here, so we\'d rather a person looked at it than show you a figure we can\'t stand behind.'],

  /* ---- Rajasthan ---- */
  NOT_JVVNL:['We couldn\'t tell which electricity company this bill is from','Right now we read Maharashtra (MSEDCL), Madhya Pradesh (MPCZ, MPEZ, MPWZ), Jaipur (JVVNL), Kanpur (KESCO) and Lucknow (MVVNL) residential solar bills. We\'re adding more states.'],
  RJ_SISTER_DISCOM:['This is an Ajmer or Jodhpur bill','In Rajasthan we can only read Jaipur (JVVNL) bills so far. Send this one to us and a person will read it for you.'],
  RJ_NO_CATEGORY:['We couldn\'t find the connection category','The "Category" line isn\'t where we expect it on this bill. Send it to us and we\'ll read it by hand.'],
  RJ_NOT_DOMESTIC:['This doesn\'t look like a home connection','Right now we only read domestic (DS) bills. Other tariffs work differently — send it to us and we\'ll take a look.'],
  RJ_NOT_SOLAR:['This bill has no solar meter on it','It doesn\'t show the separate import and export readings a solar connection has. If your solar is installed, it may not be registered on this connection yet — we can check that for you.'],
  RJ_NO_CHARGES:['We couldn\'t read every line of the bill details','One or more of the numbered charge lines isn\'t where we expect it. Send it to us and we\'ll read it by hand.'],
  RJ_NO_READINGS:['We couldn\'t find the meter readings','The import and export figures aren\'t where we expect them on this bill. Send it to us and we\'ll read it by hand.'],
  RJ_NO_HEADER:['We couldn\'t read the billing period','The reading dates, billing period or billed units aren\'t where we expect them. Send it to us and we\'ll read it by hand.'],
  RJ_NO_CLOSURE:['The numbers on this bill don\'t add up the way we expect','We add up the numbered lines on your bill and check them against its own totals. They didn\'t agree here, so we\'d rather a person looked at it than show you a figure we can\'t stand behind.'],

  /* ---- Uttar Pradesh ---- */
  NOT_UP:['We couldn\'t tell which electricity company this bill is from','Right now we read Maharashtra (MSEDCL), Madhya Pradesh (MPCZ, MPEZ, MPWZ), Jaipur (JVVNL), Kanpur (KESCO) and Lucknow (MVVNL) residential solar bills. We\'re adding more states.'],
  UP_SISTER_DISCOM:['This bill is from another part of Uttar Pradesh','In Uttar Pradesh we can only read Kanpur (KESCO) and Lucknow (MVVNL) bills so far. Send this one to us and a person will read it for you.'],
  UP_OLD_LAYOUT:['This is an older Uttar Pradesh bill format','We can read the newer bill, where the tables are numbered Table 1, Table 2 and so on. Send us a more recent bill, or send this one and a person will read it for you.'],
  UP_NO_HEADER:['We couldn\'t read the top of this bill','The connection type, billing period, load or billed units aren\'t where we expect them. Send it to us and we\'ll read it by hand.'],
  UP_NOT_DOMESTIC:['This doesn\'t look like a home connection','Right now we only read domestic (LMV-1) bills. Other tariffs work differently — send it to us and we\'ll take a look.'],
  UP_PREPAID:['This is a prepaid connection','Prepaid bills work differently, because charges come out of your recharge balance. We can\'t explain them yet — send it to us and a person will read it for you.'],
  UP_NOT_METERED:['This bill isn\'t based on a meter reading','It says the units were not taken from a normal meter reading, so we can\'t check them. Send it to us and a person will look at it.'],
  UP_NO_CHARGES:['We couldn\'t read every line of the charges','One or more of the lines in Table 1 isn\'t where we expect it. Send it to us and we\'ll read it by hand.'],
  UP_NO_READINGS:['We couldn\'t find the meter readings','The import and export figures aren\'t where we expect them on this bill. Send it to us and we\'ll read it by hand.'],
  UP_NOT_SOLAR:['This bill has no solar meter on it','It doesn\'t show the separate import and export readings a solar connection has. If your solar is installed, it may not be registered on this connection yet — we can check that for you.'],
  UP_NO_CLOSURE:['The numbers on this bill don\'t add up the way we expect','We add up the charges on your bill and check them against its own totals and the rates we know. They didn\'t agree here, so we\'d rather a person looked at it than show you a figure we can\'t stand behind.'],

  UNKNOWN:['We couldn\'t read this bill','Something went wrong while reading it.']
};

module.exports = FAIL_COPY;
