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
  NOT_MSEDCL:['We couldn\'t tell which electricity company this bill is from','Right now we read Maharashtra (MSEDCL) and Madhya Pradesh (MPCZ, MPEZ, MPWZ) residential solar bills. We\'re adding more states.'],
  NOT_RESIDENTIAL:['This looks like a commercial or industrial connection','Right now we only read Residential (LT-I) bills. Commercial and industrial tariffs work differently — send it to us and we\'ll take a look.'],
  NO_SOLAR_BLOCK:['We couldn\'t find the solar section on this bill','This may be a bill from before your solar was added to your electricity company\'s billing, or a different bill format.'],
  NO_METER_TABLE:['We couldn\'t find the meter readings','The import and export rows aren\'t where we expect them on this bill.'],
  NO_FAC_TABLE:["We couldn’t find the fuel adjustment rates","The fuel adjustment table sits directly below the energy slab rows on your bill, and it isn’t there. Send it to us and we’ll read it by hand."],
  NO_CLOSURE:['The numbers on this bill don\'t add up the way we expect','We rebuild every bill from scratch and check our total against the one printed on it. This one didn\'t match, so we\'d rather a person looked at it.'],

  /* ---- Madhya Pradesh ----
     NOT_MP never reaches the customer on its own: parsers/index.js keeps
     the more specific failure when one parser claimed the bill. It is
     here so the screen is never blank if that changes. */
  NOT_MP:['We couldn\'t tell which electricity company this bill is from','Right now we read Maharashtra (MSEDCL) and Madhya Pradesh (MPCZ, MPEZ, MPWZ) residential solar bills. We\'re adding more states.'],
  MP_OLD_TEMPLATE:['This is an older Madhya Pradesh bill format','Your electricity company changed its bill layout, and we can only read the current one. Download the latest bill from the MP portal and send us that.'],
  MP_NOT_RESIDENTIAL:['This looks like a commercial or industrial connection','Right now we only read Residential (LT-I) bills. Commercial and industrial tariffs work differently — send it to us and we\'ll take a look.'],
  MP_NO_MONTH:['We couldn\'t find the bill month','The "BILL MONTH" line isn\'t where we expect it. This may be a different bill format — send it to us and we\'ll take a look.'],
  MP_NOT_SOLAR:['This bill has no solar meter on it','It shows a single meter reading rather than the separate import and export rows a solar connection has. If your solar is installed, it may not be registered on this connection yet — we can check that for you.'],
  MP_NO_READING_TABLE:['We couldn\'t find the meter reading table','The reading columns aren\'t where we expect them on this bill. Send it to us and we\'ll read it by hand.'],
  MP_NO_NET_UNITS:['We couldn\'t find the units you were billed for','The net consumption figure isn\'t where we expect it on this bill.'],
  MP_NO_CHARGE_BLOCK:['We couldn\'t find the charge breakdown','The "DETAILED BILL BREAKUP" section isn\'t where we expect it on this bill.'],
  MP_NO_CLOSURE:['The numbers on this bill don\'t add up the way we expect','Your bill prints its own breakdown and its own formula, and we check both against the total. They didn\'t agree here, so we\'d rather a person looked at it than show you a figure we can\'t stand behind.'],

  UNKNOWN:['We couldn\'t read this bill','Something went wrong while reading it.']
};

module.exports = FAIL_COPY;
