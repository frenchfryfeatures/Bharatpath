import { parsePhoneNumberFromString } from 'libphonenumber-js/max';

const INDIAN_MOBILE_LENGTH = 10;
const ACCEPTED_INDIAN_PHONE_TYPES = new Set(['MOBILE', 'FIXED_LINE_OR_MOBILE', 'FIXED_LINE']);

export function hasPhoneMask(value: string) {
  return /[xX*\u2022]/.test(value) && /^[+\d().\s\-xX*\u2022]+$/.test(value);
}

export function indianMobileDigits(value: string): string | undefined {
  const input = value.trim();
  let digits = input.replace(/[^0-9]/g, '');
  if (input.startsWith('+')) {
    if (!digits.startsWith('91')) return undefined;
    digits = digits.slice(2);
  } else if (digits.length === 12 && digits.startsWith('91')) {
    digits = digits.slice(2);
  } else if (digits.length === 11 && digits.startsWith('0')) {
    digits = digits.slice(1);
  }
  return digits.slice(0, INDIAN_MOBILE_LENGTH);
}

export function indianMobileError(value: string | null | undefined) {
  if (!value?.trim()) return '';
  const compact = value.replace(/[().\s-]/g, '');
  const error = 'Enter a valid 10-digit Indian mobile number.';
  if (!/^(?:\+91)?[6-9][0-9]{9}$/.test(compact)) return error;
  const phone = parsePhoneNumberFromString(compact, 'IN');
  const type = phone?.getType();
  return phone?.country === 'IN' && phone.isValid() && type !== undefined && ACCEPTED_INDIAN_PHONE_TYPES.has(type)
    ? ''
    : error;
}
