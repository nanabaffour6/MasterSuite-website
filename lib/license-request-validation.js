/** Shared browser/server validation. Formatting is not proof of school identity. */
export const REQUEST_TYPES = [
  {
    value: 'New',
    title: 'New Licence',
    description:
      'For schools installing and activating MasterSuite for the first time.',
  },
  {
    value: 'Renewal',
    title: 'Licence Renewal',
    description:
      'For existing MasterSuite users whose licence has expired or is approaching expiration.',
  },
  {
    value: 'Transfer',
    title: 'Licence Transfer',
    description:
      'For existing users who need to transfer their MasterSuite licence to another computer.',
  },
];
export const POSITIONS = [
  'Proprietor',
  'Headteacher',
  'Administrator',
  'Teacher',
  'Other',
];
export const FIELD_LABELS = {
  fullName: 'Full Name',
  schoolName: 'School Name',
  schoolId: 'School ID',
  position: 'Position in School',
  email: 'Email Address',
  phone: 'Phone / WhatsApp Number',
  location: 'School Location',
  machineId: 'Machine ID',
  requestType: 'Request Type',
  additional: 'Additional Information',
};
export const EMPTY_DETAILS = {
  fullName: '',
  schoolName: '',
  schoolId: '',
  position: '',
  email: '',
  phone: '',
  location: '',
  machineId: '',
  requestType: '',
  additional: '',
  confirmed: '',
  website: '',
};
export const FIELD_LIMITS = {
  fullName: 200,
  schoolName: 200,
  schoolId: 100,
  position: 30,
  email: 254,
  phone: 50,
  location: 200,
  machineId: 100,
  requestType: 20,
  additional: 1000,
};
const disposableDomains = new Set([
  'mailinator.com',
  'guerrillamail.com',
  'guerrillamail.net',
  'guerrillamail.org',
  'guerrillamailblock.com',
  'sharklasers.com',
  'grr.la',
  'pokemail.net',
  'spam4.me',
  'tempmail.com',
  'temp-mail.org',
  '10minutemail.com',
  '10minutemail.net',
  'yopmail.com',
  'yopmail.fr',
  'getnada.com',
  'trashmail.com',
  'throwawaymail.com',
  'example.com',
  'example.net',
  'example.org',
]);
const placeholder =
  /^(?:test(?:\s+(?:name|school|user|location))?|fake(?:\s+school)?|unknown|none|n\/?a|not\s+(?:available|provided)|asdf|qwerty|xxx+|abc|school\s+name|full\s+name|your\s+(?:name|school)|my\s+school|john\s+doe|jane\s+doe|lorem\s+ipsum)$/iu;

/** @param {string} field @param {string} value */
export function normalizeField(field, value) {
  let cleaned = value.normalize('NFC').trim();
  if (field === 'additional') return cleaned.replace(/\r\n?/g, '\n');
  cleaned = cleaned.replace(/\s+/g, ' ');
  if (field === 'email') return cleaned.toLowerCase();
  if (field === 'schoolId' || field === 'machineId')
    return cleaned.toUpperCase();
  if (field === 'phone') {
    cleaned = cleaned.replace(/[\s().-]/g, '').replace(/^00/, '+');
    if (/^0[2-9]\d{8}$/.test(cleaned)) return '+233' + cleaned.slice(1);
    if (/^233[2-9]\d{8}$/.test(cleaned)) return '+' + cleaned;
  }
  return cleaned;
}

/** Reads the text from "Copy Activation Details" in MasterSuite.
 * @param {string} text */
export function readActivationDetails(text) {
  /** @param {string} label @param {'schoolName'|'schoolId'|'machineId'|'phone'} field */
  const find = (label, field) => {
    const match = new RegExp(`${label}[ \\t]*:[ \\t]*([^\\r\\n]*)`, 'i').exec(
      text,
    );
    const raw = (match?.[1] ?? '').trim();
    return /^not (?:available|provided)$/i.test(raw)
      ? ''
      : normalizeField(field, raw).slice(0, FIELD_LIMITS[field]);
  };
  return {
    schoolName: find('School Name', 'schoolName'),
    schoolId: find('School ID', 'schoolId'),
    machineId: find('Machine ID', 'machineId'),
    phone: find('Phone Number', 'phone'),
  };
}

/** The same lines go into the email, WhatsApp and the License Generator.
 * @param {Record<string, string>} details */
export function requestLines(details) {
  return Object.entries(FIELD_LABELS).map(
    ([key, label]) => `${label}: ${details[key] || 'None'}`,
  );
}

/** @param {Record<string, unknown>} input */
export function validateLicenseDetails(input) {
  /** @type {Record<string, string>} */
  const errors = {};
  const details = { ...EMPTY_DETAILS };
  for (const field of Object.keys(FIELD_LABELS)) {
    const raw = input[field];
    if (typeof raw !== 'string') {
      errors[field] = `${FIELD_LABELS[field]} is required.`;
      continue;
    }
    const value = normalizeField(field, raw);
    details[field] = value;
    if (!value) {
      if (field !== 'additional')
        errors[field] = `${FIELD_LABELS[field]} is required.`;
    } else if (
      raw.length > FIELD_LIMITS[field] ||
      value.length > FIELD_LIMITS[field]
    )
      errors[field] = `Use no more than ${FIELD_LIMITS[field]} characters.`;
    else if (
      raw.split('').some((character) => {
        const code = character.charCodeAt(0);
        return (
          (code < 32 || code === 127) &&
          !(field === 'additional' && [9, 10, 13].includes(code))
        );
      }) ||
      /[<>\u202a-\u202e\u2066-\u2069]/u.test(value)
    )
      errors[field] = 'Remove control characters or markup and use plain text.';
  }
  for (const field of ['fullName', 'schoolName', 'location']) {
    const value = details[field];
    if (
      !errors[field] &&
      (value.length < 3 ||
        (value.match(/\p{L}/gu)?.length ?? 0) < 3 ||
        placeholder.test(value) ||
        /^(.)\1{3,}$/iu.test(value))
    )
      errors[field] = `Enter your actual ${FIELD_LABELS[field].toLowerCase()}.`;
  }
  if (!errors.fullName && !/^[\p{L}\p{M} .,'’-]+$/u.test(details.fullName))
    errors.fullName =
      'Use letters, spaces, apostrophes, full stops or hyphens for your name.';
  if (!errors.email) {
    const [local, domain, extra] = details.email.split('@');
    if (
      extra !== undefined ||
      !local ||
      local.length > 64 ||
      !/^[A-Za-z0-9.!#$%&'*+/=?^_`{|}~-]+$/.test(local) ||
      local.startsWith('.') ||
      local.endsWith('.') ||
      local.includes('..') ||
      !domain ||
      domain.length > 253 ||
      !/^(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,63}$/.test(domain)
    )
      errors.email = 'Enter a valid email address, such as name@school.edu.gh.';
    else if (
      [...disposableDomains].some(
        (blocked) => domain === blocked || domain.endsWith('.' + blocked),
      )
    )
      errors.email =
        'Use a permanent email address where you can receive your licence.';
  }
  if (!errors.phone) {
    const digits = details.phone.replace(/^\+/, '');
    if (
      !/^(?:\+[1-9]\d{6,14}|[1-9]\d{8,14})$/.test(details.phone) ||
      /^(\d)\1+$/.test(digits) ||
      /^(?:0?1234567890?|9876543210?)$/.test(digits) ||
      (digits.startsWith('233') && !/^233[2-9]\d{8}$/.test(digits))
    )
      errors.phone =
        'Enter a valid phone number. Include the country code for numbers outside Ghana.';
  }
  if (
    !errors.schoolId &&
    (!/^[A-Z0-9][A-Z0-9._-]{2,99}$/.test(details.schoolId) ||
      /^(?:TEST|FAKE|UNKNOWN|NONE|NA|ASDF|QWERTY|XXX+|SCHOOL[._-]?ID)$/.test(
        details.schoolId,
      ))
  )
    errors.schoolId =
      'Copy the School ID exactly as shown in MasterSuite Desktop.';
  if (
    !errors.machineId &&
    !/^(?:MS-(?:[A-F0-9]{4}-){3}[A-F0-9]{4}|[A-F0-9]{32,64}|[A-F0-9]{8}-(?:[A-F0-9]{4}-){3}[A-F0-9]{12})$/.test(
      details.machineId,
    )
  )
    errors.machineId =
      'Copy the complete Machine ID from the computer being licensed.';
  if (!errors.schoolId && /^0+$/.test(details.schoolId))
    errors.schoolId = 'Copy the existing School ID from MasterSuite Desktop.';
  if (
    !errors.machineId &&
    /^0+$/.test(details.machineId.replace(/^MS-/, '').replaceAll('-', ''))
  )
    errors.machineId = 'Copy the existing Machine ID from MasterSuite Desktop.';
  if (!POSITIONS.includes(details.position))
    errors.position = 'Select your position in the school.';
  if (!REQUEST_TYPES.some((type) => type.value === details.requestType))
    errors.requestType = 'Select a licence request type.';
  if (input.confirmed !== 'yes')
    errors.confirmed = 'Confirm that the information provided is accurate.';
  details.confirmed = input.confirmed === 'yes' ? 'yes' : '';
  details.website = typeof input.website === 'string' ? input.website : '';
  return { details, errors, valid: Object.keys(errors).length === 0 };
}
