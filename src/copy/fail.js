const FAIL_COPY={
  NO_PDFJS:['We couldn\'t start the bill reader','The bill reader didn\'t load. Check your connection and try again.'],
  NOT_A_PDF:['This looks like a photo, not a PDF','We can read the PDF that MSEDCL emails you, or the one you download from mahadiscom.in. Photos and screenshots need a person to look at them.'],
  NO_TEXT:['This PDF is a scan, not a bill file','It has no readable text inside — it\'s a picture of a bill. Send us the original PDF from MSEDCL if you have it, or we\'ll read this one for you.'],
  SCANNED_PHOTO:['This looks like a bill photographed through a scanning app','Scanning apps read the text with their own character recognition, which can misread digits and labels — not reliable enough for us to trust automatically. Send us the original PDF MSEDCL emailed you, or the one from mahadiscom.in, and we\'ll read it directly.'],
  NOT_MSEDCL:['This doesn\'t look like an MSEDCL bill','Right now we can only read Maharashtra (MSEDCL) bills. We\'re adding more states.'],
  NOT_RESIDENTIAL:['This looks like a commercial or industrial connection','Right now we only read MSEDCL Residential (LT-I) bills. Commercial and industrial tariffs work differently — send it to us and we\'ll take a look.'],
  NO_SOLAR_BLOCK:['We couldn\'t find the solar section on this bill','This may be a bill from before your solar was added to MSEDCL\'s billing, or a different bill format.'],
  NO_METER_TABLE:['We couldn\'t find the meter readings','The import and export rows aren\'t where we expect them on this bill.'],
  NO_CLOSURE:['The numbers on this bill don\'t add up the way we expect','We rebuild every bill from scratch and check our total against the one printed on it. This one didn\'t match, so we\'d rather a person looked at it.'],
  UNKNOWN:['We couldn\'t read this bill','Something went wrong while reading it.']
};

module.exports = FAIL_COPY;
