export type LegalIdType = 'CC' | 'CE' | 'NIT' | 'PP';

export const LEGAL_ID_TYPES: readonly LegalIdType[] = ['CC', 'CE', 'NIT', 'PP'];

const LEGAL_ID_PATTERNS: Record<LegalIdType, RegExp> = {
  CC: /^\d{6,10}$/,
  CE: /^\d{6,10}$/,
  NIT: /^\d{9,10}$/,
  PP: /^[A-Za-z0-9]{5,20}$/,
};

export const isValidLegalId = (type: LegalIdType, value: string): boolean =>
  LEGAL_ID_PATTERNS[type].test(value);

/** The customer is the card holder. */
export type CustomerData = {
  fullName: string;
  /** Normalized to lower case and trimmed. */
  email: string;
  phoneNumber: string;
  legalIdType: LegalIdType;
  legalId: string;
};
