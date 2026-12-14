export interface RedactionCounts {
  email: number;
  phone: number;
  id: number;
  name: number;
  address: number;
  dob: number;
}

export interface Redacted {
  text: string;
  counts: RedactionCounts;
}

/** Largest text redaction will scan. Bigger input is refused, never truncated (a cut would leak the tail unmasked). */
export const MAX_REDACT_CHARS = 100_000;

/** Thrown before any scanning when the text is over MAX_REDACT_CHARS. The message is fixed and never carries the text. */
export class InputTooLargeError extends Error {
  constructor() {
    super("Text is too large to redact");
    this.name = "InputTooLargeError";
  }
}

/**
 * What redaction cannot do. Shown to the customer and checked by tests (spec behaviour 20).
 * Redaction is risk reduction, not anonymisation.
 */
export const REDACTION_LIMITS: readonly string[] = [
  "Scanned pages and photos: text inside images is not read here, so identifiers in a scan are not masked.",
  "Handwriting: handwritten identifiers cannot be reliably found.",
  "Stamps, logos and letterheads in images are not masked.",
  "Names and addresses in free text with no label or title (for example inside a sentence) may be missed.",
  "A value on the line after its label (for example a name under an empty 'Name:' line) is not masked, because that line may be a measurement.",
  "Twelve-digit numbers with no Aadhaar label and no hyphens are not masked, because they cannot be told apart from other numbers.",
  "Identifiers split across lines, or written in a format not listed here, may be missed. An address is masked over at most four following lines, and only while each line ends with a comma.",
  "An explicit 'Name:' label masks the whole value up to the next comma, semicolon or bar, so a measurement written after it on the same line with no comma between is masked too.",
  "In a table, the cell after a 'Name' or 'Address' cell is masked (even in a header row), but names and addresses in the column under such a header are not. A tab-separated 'Name' header masks the next word too.",
  "A name written in capitals after a title (MR. RAHUL SHARMA) is masked, so a heading such as 'MR IMAGING REPORT' is masked too.",
  "Numbers after labels such as Sample ID, Order No or Invoice No are masked as an id even though they are not personal, so a reference you want kept may be hidden.",
  "Three groups of digits shaped like a phone number (for example 100 200 3000) are masked as a phone number.",
  "A reference or visit number is masked only when it holds a letter or five digits in a row, so a short one (Sample ID 1234) may be left. A bare 'Client:' or 'Member:' label skips a first word followed by a number (a measurement), so a name that is followed by a number may be left.",
  "A name label followed by two or more spaces and no colon masks capitalised words only; 'Master' before one of a few common words (Class, Plan) and S/o, W/o, D/o in lower case are not read as names.",
];

// Label patterns stay on one line: [ \t] and [^\n\r], never \s, so a label can not reach into the next line
// and mask a measurement. Every quantifier is bounded or anchored to a label, so the cost stays linear in the
// input (checked at MAX_REDACT_CHARS by the tests).

// Format characters (zero-width space and joiners, direction marks, soft hyphen, byte-order mark).
const ZERO_WIDTH = /\p{Cf}/gu;
// Every space separator (non-breaking, em, thin, ideographic and so on) becomes a plain space.
const UNICODE_SPACES = /\p{Zs}/gu;
const LINE_SEPARATORS = /[\p{Zl}\p{Zp}]/gu;

// Full-width ASCII forms (U+FF01 to U+FF5E) map one for one to ASCII (U+0021 to U+007E).
const FULL_WIDTH_ASCII = /[！-～]/g;

/**
 * Makes the text one plain shape before matching: zero-width characters removed, full-width ASCII turned into
 * ASCII, exotic spaces turned into a plain space. Otherwise a zero-width space or a non-breaking space inside an
 * identifier would hide it from every pattern below. Only these changes are made: NFKC is NOT used, because it
 * rewrites units (10⁹ to 109, µ to μ, m² to m2, ℃ to °C) and would change what the provider reads and what a
 * quote has to match.
 */
function normaliseForScan(input: string): string {
  return input
    .replace(ZERO_WIDTH, "")
    .replace(FULL_WIDTH_ASCII, (c) => String.fromCharCode(c.charCodeAt(0) - 0xfee0))
    .replace(UNICODE_SPACES, " ")
    .replace(LINE_SEPARATORS, "\n");
}

// Emails are found from each "@" outwards, with bounded reach on both sides. A single regex that starts at
// every letter ("a" repeated 100,000 times) is quadratic, so it is not used.
const LOCAL_CHAR = /[\p{L}\p{N}\p{M}._%+-]/u;
const DOMAIN_CHAR = /[\p{L}\p{N}\p{M}.-]/u;
const DOMAIN_MATCH = /^[\p{L}\p{N}\p{M}.-]*\.\p{L}{2,}/u;
const EMAIL_LOCAL_MAX = 254;
const EMAIL_DOMAIN_MAX = 255;

function maskEmails(text: string): { text: string; count: number } {
  let at = text.indexOf("@");
  if (at === -1) return { text, count: 0 };
  let out = "";
  let last = 0;
  let count = 0;
  while (at !== -1) {
    let start = at;
    while (start > last && at - start < EMAIL_LOCAL_MAX && LOCAL_CHAR.test(text[start - 1])) start--;
    let end = at + 1;
    while (end < text.length && end - at <= EMAIL_DOMAIN_MAX && DOMAIN_CHAR.test(text[end])) end++;
    const domain = DOMAIN_MATCH.exec(text.slice(at + 1, end));
    if (start < at && domain !== null) {
      out += text.slice(last, start) + "[EMAIL]";
      last = at + 1 + domain[0].length;
      count += 1;
      at = text.indexOf("@", last);
    } else {
      at = text.indexOf("@", at + 1);
    }
  }
  return { text: out + text.slice(last), count };
}

// Between the label and the digits only punctuation and words like "card" and "number" are allowed, so
// "Aadhaar steps 2100 2300 2500" is not read as an identifier.
const AADHAAR_LABELLED =
  /(\b(?:Aadhaar|Aadhar|UIDAI|UID)\b(?:[ \t:#.\-–]|\b(?:card|number|no|num|id|is)\b)*)\d{4}[ -]?\d{4}[ -]?\d{4}(?!\d)/gi;
const AADHAAR_HYPHENATED = /(?<!\d)\d{4}-\d{4}-\d{4}(?!\d)/g;
const PAN_LABELLED = /\b(PAN)([ \t]*(?:[:#\-–][ \t]*)?)[A-Za-z]{5}[ \t]?\d{4}[ \t]?[A-Za-z]\b/gi;
const PAN_LIKE = /\b[A-Z]{5}\d{4}[A-Z]\b/gi;
// A PAN written with spaces ("ABCDE 1234 F") is matched in capitals only, so "Squat 1000 g" is not one.
const PAN_SPACED = /\b[A-Z]{5}[ ]?\d{4}[ ]?[A-Z]\b/g;
// The id token must contain a digit, so "MRN is" or "Passport no" never swallows the next word. The token is
// capped at 79 characters, which keeps the scan bounded.
// "No", "No." or "Number" may follow the label ("UHID No: 12345678", "MRN No.: 556677").
const LABELLED_ID =
  /\b((?:Patient ID|MRN|UHID|Insurance ID|PID\b|Pt\.?[ \t]+ID\b)(?:[ \t]+(?:no\b\.?|number\b|num\b\.?))?|Member[ \t]+(?:ID\b|no\b\.?|number\b|num\b\.?)|Membership[ \t]+(?:ID\b|no\b\.?|number\b|num\b\.?)|(?:Client|Customer)[ \t]+(?:ID\b|no\b\.?|number\b)|Reg(?:istration)?[ \t]+(?:no\b\.?|number\b|num\b\.?)|(?:MR|IPD|OPD|OP|Card)[ \t]+(?:no\b\.?|number\b)|Passport(?: no\.?| number)?|Voter ID|Policy(?: no\.?| number)|Account(?: no\.?| number| num\.?))([ \t]*(?:(?:is\b|[:#\-–])[ \t]*){0,3})[A-Za-z0-9-]{0,39}\d[A-Za-z0-9-]{0,39}/gi;
// The token must hold a letter or five digits in a row, so "Ref no: 10-12 reps" and "Visit number 12" stay.
// Numbers of things that are not people (a lab sample, an order, an invoice) are masked as an id. Left alone,
// a ten-digit one would be reported as a phone number.
const OTHER_ID =
  /\b((?:Sample|Specimen|Order|Invoice|Receipt|Reference|Ref|Report|Booking|Accession|Lab|Visit|Bill|Case|Ticket)[ \t]+(?:ID\b|no\b\.?|number\b|num\b\.?))([ \t]*(?:(?:is\b|[:#\-–])[ \t]*)?)(?=[A-Za-z0-9-]{0,39}(?:[A-Za-z]|\d{5}))[A-Za-z0-9-]{0,39}\d[A-Za-z0-9-]{0,39}/gi;
// "Epic 5x5 program" is a workout, not a voter card. EPIC is masked after a separator ("EPIC: AB12345") or when
// a bare number has the real shape: two or three letters then six to eight digits.
const EPIC_ID =
  /\b(EPIC)(?:([ \t]*(?:is\b[ \t]*|[:#\-–][ \t]*))(?=[A-Za-z0-9-]{4})[A-Za-z0-9-]{0,39}\d[A-Za-z0-9-]{0,39}|([ \t]+)[A-Za-z]{2,3}\d{6,8}\b)/gi;
// A leading 0 (09876543210) or +91 is part of the number.
const PHONE = /(?<![\d.])(?:\+91[\s-]?|0)?[6-9]\d{4}[\s.-]?\d{5}(?!\d)/g;
const PHONE_INTERNATIONAL = /(?<![\d.])\+\d{1,3}[ -]?\(?\d{1,4}\)?(?:[ -]?\d{2,4}){2,4}(?!\d)/g;
const PHONE_LANDLINE = /(?<![\d.])\(?0\d{2,4}\)?[ -]\d{3,4}[ -]?\d{4}(?!\d)/g;
// 3-3-4 groups: 987 654 3210, 555-123-4567, (555) 123-4567.
const PHONE_SPACED = /(?<![\d.,])(?:\(\d{3}\)|\d{3})[ -]\d{3}[ -]\d{4}(?![\d.,])/g;
// Day-month-year (with an ordinal such as 12th), month-day-year, year-first (ISO or with / or .), or a bare
// year. A bare year is only masked after a date-of-birth label. No capture groups: DOB_LINE reads groups 1 and 2.
// Spaces around the slashes ("12 / 03 / 1994") are allowed in the first form.
const DATE_VALUE = String.raw`(?:\d{1,2}[ \t]*[/.-][ \t]*\d{1,2}[ \t]*[/.-][ \t]*\d{2,4}|\d{1,2}(?:st|nd|rd|th)?[ /.-]\w{1,12}[ /.-]\d{2,4}|[A-Za-z]{3,9}\.?[ \t]+\d{1,2}(?:st|nd|rd|th)?,?[ \t]+\d{4}|\d{4}[-/.]\d{2}[-/.]\d{2}|(?<!\d)\d{4}(?!\d))`;
const DOB_LINE = new RegExp(
  String.raw`\b(DOB|D\.O\.B\.?|D[ \t]O[ \t]B|Date of birth|Birth date|Birthday|Born)([ \t]*(?:[:-][ \t]*)?(?:(?:on|in)[ \t]+)?)${DATE_VALUE}`,
  "gi",
);
// A date of birth written in brackets after an age ("Age: 32 (12-03-1994)"): the date is masked, the age is kept.
const AGE_DOB = new RegExp(
  String.raw`\b(Age[ \t]*(?:[:-][ \t]*)?\d{1,3}(?:[ \t]*(?:years?|yrs?|y)\b)?[ \t]*\([ \t]*)${DATE_VALUE}([ \t]*\))`,
  "gi",
);
// A labelled address masks its own line and, while a line ends with a comma, up to four lines after it. Up to two
// words may come before "Address" (Residential, Permanent, Patient, Current, Correspondence, Office and so on).
// "Address Line 1" to "Address Line 3" are labels too. A colon, a dash, an en or em dash, an equals sign or a tab
// separates the label from its value.
const ADDRESS_LINE =
  /^([ \t]*(?:[-*•][ \t]+)?(?:[A-Za-z]{1,20}[ \t]+){0,2}(?:Address|Residence)(?:[ \t]+(?:Line[ \t]*)?\d)?(?:[ \t]*[:\-–—=]|\t)[ \t]*)[^\n\r]+(?:(?<=,[ \t]*)\r?\n[^\n\r]+){0,4}/gim;
// An address label in the middle of a line, after a comma or semicolon ("Name: Rahul Sharma, Address: 12 Road"):
// masks the rest of that line.
const ADDRESS_INLINE =
  /([,;][ \t]*(?:[A-Za-z]{1,20}[ \t]+){0,2}(?:Address|Residence)(?:[ \t]+(?:Line[ \t]*)?\d)?(?:[ \t]*[:\-–—=]|\t)[ \t]*)[^\n\r]+/gi;
// An explicit name label at the start of a line ("Name:", "Patient name:", "- First name:", "Patient's Name:")
// masks the rest of the line up to a comma, semicolon or bar, in any case and any script, so a long or accented
// name is not left half visible. A tab also separates a label from its value. "Exercise name: Bench press" is
// not at the start of a line and is left alone.
const NAME_LINE_EXPLICIT =
  /^([ \t]*(?:[-*•][ \t]+)?(?:Patient name|Full name|First name|Last name|Given name|Surname|Client name|Customer name|Member name|Applicant name|Guardian name|Nominee name|Employee name|Guest name|Emergency contact name|Pt\.?[ \t]+name|(?:Patient|Member|Client|Customer)['’]s[ \t]+name|Name|Father['’]?s name|Mother['’]?s name)(?: *[:\-–—=]| *\t)[ \t]*)[^\n\r,;|\t ][^\n\r,;|\t]*/gim;
// A form that prints a name label and its value in columns, with two or more spaces and no colon
// ("Patient Name  Rahul Sharma    Age 32"). Only capitalised words joined by a single space are masked, so a
// lower-case measurement after the label is left alone. No "i" flag: with it \p{Lu} would match lower case.
const NAME_LINE_SPACED = new RegExp(
  String.raw`^([ \t]*(?:[-*•][ \t]+)?(?:[Pp]atient|[Ff]ull|[Mm]ember|[Cc]lient|[Cc]ustomer|[Pp]t\.?)[ \t]+(?:[Nn]ame|NAME)[ \t]{2,})\p{Lu}[\p{L}'.-]*(?: \p{Lu}[\p{L}'.-]*){0,5}`,
  "gmu",
);
// A table row such as "| Name | Rahul Sharma | Age |": the cell after the Name (or Address) cell. The cell body
// starts on a character that is not a space, tab or bar, so the leading spaces can not be matched two ways (the
// old shape took 8 seconds on a long run of spaces).
const NAME_TABLE_CELL =
  /(\|[ \t]*(?:(?:Patient|Full|First|Last|Client|Customer)[ \t]+)?Name[ \t]*\|[ \t]*)[^|\n\r \t](?:[^|\n\r]*[^|\n\r \t])?/gi;
const ADDRESS_TABLE_CELL =
  /(\|[ \t]*(?:(?:Home|Residential|Permanent|Current|Patient|Office)[ \t]+)?Address[ \t]*\|[ \t]*)[^|\n\r \t](?:[^|\n\r]*[^|\n\r \t])?/gi;
// A bare label ("Member:", "Client:") is often a heading, so it masks capitalised name words only.
// "Member: since 2020, squat 100 kg" is not a name.
const NAME_WORDS = String.raw`\p{Lu}[\p{L}'.-]*(?:[ \t]+\p{Lu}[\p{L}'.-]*){0,5}`;
// A measurement name followed by a number ("Client: Hb 13.5 g/dL") is not a name: the guard after the separator
// skips a first word that is directly followed by a digit.
const NAME_LINE_BARE = new RegExp(
  String.raw`^([ \t]*(?:[-*•][ \t]+)?(?:Client|Customer|Member|Patient|Spouse|Guardian|Nominee|Applicant|Employee|Guest|Contact [Pp]erson|Emergency [Cc]ontact)[ \t]*[:\-–—][ \t]*)(?!\p{Lu}[\p{L}'.-]*[ \t]+\d)${NAME_WORDS}`,
  "gmu",
);
const TITLED_NAME = /\b(?:Dr|Mr|Mrs|Ms|Miss|Prof|Smt|Shri|Shrimati)\.?[ \t]+(?:[A-Z]\.?[ \t]+){0,3}[A-Z][a-z]+(?:[ \t]+[A-Z][a-z]+){0,3}/g;
// "Master" is a title for a boy but also a word in "Master Class", so a few common words after it are skipped.
const TITLED_MASTER =
  /\bMaster[ \t]+(?!(?:Class|Plan|Chef|Cleanse|Program|Programme|Bedroom|Key|Set|Split|Routine|Schedule)\b)[A-Z][a-z]+(?:[ \t]+[A-Z][a-z]+){0,3}/g;
// S/o, W/o and D/o (son, wife, daughter of) and the name after it.
const RELATION_NAME = new RegExp(
  String.raw`(\b[SWD]/[Oo]\b[ \t]*(?::[ \t]*)?)\p{Lu}[\p{L}'.-]*(?:[ \t]+\p{Lu}[\p{L}'.-]*){0,5}`,
  "gu",
);
// Reports often print the whole name in capitals ("MR. RAHUL SHARMA 32Y/M"). Capitals only, so "MRI" and "Ms" are
// not matched; the name words are two or more capital letters.
const TITLED_NAME_UPPER = /\b(?:DR|MR|MRS|MS|MISS|PROF)\.?[ \t]+(?:[A-Z]\.?[ \t]+){0,3}[A-Z]{2,}(?:[ \t]+[A-Z]{2,}){0,3}/g;

/**
 * Masks identifiers before any text goes to an outside provider. Measurements and their dates are left alone.
 * The returned text is the normalised text (see normaliseForScan: zero-width characters removed, full-width ASCII
 * and exotic spaces made plain, units left exactly as written). Throws InputTooLargeError, before any
 * scanning, for text over MAX_REDACT_CHARS.
 */
export function redactForProvider(input: string): Redacted {
  if (input.length > MAX_REDACT_CHARS) throw new InputTooLargeError();
  const counts: RedactionCounts = { email: 0, phone: 0, id: 0, name: 0, address: 0, dob: 0 };
  let text = normaliseForScan(input);
  // The cap is checked again on what is actually scanned, so a change to the normaliser can never let more through.
  if (text.length > MAX_REDACT_CHARS) throw new InputTooLargeError();

  const apply = (re: RegExp, key: keyof RedactionCounts, replace: (...m: string[]) => string) => {
    text = text.replace(re, (...m: string[]) => {
      counts[key] += 1;
      return replace(...m);
    });
  };

  apply(DOB_LINE, "dob", (_m, label, sep) => `${label}${sep}[DOB]`);
  apply(ADDRESS_LINE, "address", (_m, label) => `${label}[ADDRESS]`);
  apply(AGE_DOB, "dob", (_m, before, after) => `${before}[DOB]${after}`);
  apply(NAME_LINE_EXPLICIT, "name", (_m, label) => `${label}[NAME]`);
  apply(NAME_LINE_SPACED, "name", (_m, label) => `${label}[NAME]`);
  apply(ADDRESS_INLINE, "address", (_m, label) => `${label}[ADDRESS]`);
  apply(NAME_TABLE_CELL, "name", (_m, label) => `${label}[NAME]`);
  apply(ADDRESS_TABLE_CELL, "address", (_m, label) => `${label}[ADDRESS]`);
  apply(NAME_LINE_BARE, "name", (_m, label) => `${label}[NAME]`);
  apply(TITLED_NAME, "name", () => "[NAME]");
  apply(TITLED_NAME_UPPER, "name", () => "[NAME]");
  apply(TITLED_MASTER, "name", () => "[NAME]");
  apply(RELATION_NAME, "name", (_m, label) => `${label}[NAME]`);
  const emails = maskEmails(text);
  text = emails.text;
  counts.email += emails.count;
  apply(AADHAAR_LABELLED, "id", (_m, label) => `${label}[ID]`);
  apply(AADHAAR_HYPHENATED, "id", () => "[ID]");
  apply(PAN_LABELLED, "id", (_m, label, sep) => `${label}${sep}[ID]`);
  apply(PAN_LIKE, "id", () => "[ID]");
  apply(PAN_SPACED, "id", () => "[ID]");
  apply(LABELLED_ID, "id", (_m, label, sep) => `${label}${sep}[ID]`);
  apply(OTHER_ID, "id", (_m, label, sep) => `${label}${sep}[ID]`);
  apply(EPIC_ID, "id", (_m, label, sepWithSeparator, sepBare) => `${label}${sepWithSeparator ?? sepBare ?? ""}[ID]`);
  apply(PHONE, "phone", () => "[PHONE]");
  apply(PHONE_INTERNATIONAL, "phone", () => "[PHONE]");
  apply(PHONE_LANDLINE, "phone", () => "[PHONE]");
  apply(PHONE_SPACED, "phone", () => "[PHONE]");

  return { text, counts };
}
