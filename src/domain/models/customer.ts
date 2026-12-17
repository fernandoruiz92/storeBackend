export type LegalIdType = 'CC' | 'CE' | 'NIT' | 'PP';

export const LEGAL_ID_TYPES: readonly LegalIdType[] = ['CC', 'CE', 'NIT', 'PP'];

export type CustomerData = {
  fullName: string;
  /** Normalized to lower case and trimmed. */
  email: string;
  phoneNumber: string;
  legalIdType?: LegalIdType;
  legalId?: string;
};
