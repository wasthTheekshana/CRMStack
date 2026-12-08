/**
 * Admin-editable dropdown lists (inquiry sources, revision reasons).
 * Items keep a stable id so later phases can reference them even after a rename.
 */

export interface LookupItem { id: string; name: string }

export interface LookupLists {
  /** Special and Pest Control jobs. */
  inquirySources:  LookupItem[];
  regularInquirySources: LookupItem[];
  revisionReasons: LookupItem[];
}

const LIST_KEYS = ['inquirySources', 'regularInquirySources', 'revisionReasons'] as const;

/** AES keeps a separate source list for Regular jobs; Pest Control follows Special. */
export const sourcesFor = (lists: LookupLists, track: 'regular' | 'special' | 'petty'): LookupItem[] =>
  track === 'regular' ? lists.regularInquirySources : lists.inquirySources;
const MAX_ITEMS = 50;
const MAX_ID    = 50;
const MAX_NAME  = 100;

export const DEFAULT_LOOKUP_LISTS: LookupLists = {
  inquirySources: [
    { id: 'src_personal',       name: 'Personal Contact' },
    { id: 'src_direct_call',    name: 'Direct Call' },
    { id: 'src_direct_email',   name: 'Direct Email' },
    { id: 'src_facebook',       name: 'Facebook' },
    { id: 'src_instagram',      name: 'Instagram' },
    { id: 'src_bni',            name: 'BNI' },
    { id: 'src_messenger',      name: 'Messenger' },
    { id: 'src_tender',         name: 'Tender' },
    { id: 'src_fmi',            name: 'FMI' },
    { id: 'src_kapruka',        name: 'Kapruka' },
    { id: 'src_invoicing_only', name: 'Invoicing only' },
  ],
  regularInquirySources: [
    { id: 'src_personal',         name: 'Personal Contact' },
    { id: 'src_direct_call',      name: 'Direct Call' },
    { id: 'src_email',            name: 'Email' },
    { id: 'src_facebook',         name: 'Facebook' },
    { id: 'src_instagram',        name: 'Instagram' },
    { id: 'src_bni',              name: 'BNI' },
    { id: 'src_messenger',        name: 'Messenger' },
    { id: 'src_office',           name: 'Office' },
    { id: 'src_tender',           name: 'Tender' },
    { id: 'src_customer_inquiry', name: 'Customer Inquiry' },
    { id: 'src_fmi',              name: 'FMI' },
  ],
  revisionReasons: [
    { id: 'rev_customer_request',    name: 'Customer Request / Negotiation' },
    { id: 'rev_management_decision', name: 'Management Decision' },
    { id: 'rev_scope_modification',  name: 'Scope Modification' },
    { id: 'rev_wage_increase',       name: 'Wage Increase' },
  ],
};

/** Returns an error message, or null when the value is a valid (possibly partial) lookupLists object. */
export function validateLookupLists(v: unknown): string | null {
  if (v === null || typeof v !== 'object' || Array.isArray(v)) {
    return 'lookupLists must be an object';
  }
  const obj = v as Record<string, unknown>;

  for (const key of Object.keys(obj)) {
    if (!(LIST_KEYS as readonly string[]).includes(key)) return `Unknown list: ${key}`;
  }

  for (const key of LIST_KEYS) {
    const list = obj[key];
    if (list === undefined) continue;
    if (!Array.isArray(list)) return `${key} must be an array`;
    if (list.length > MAX_ITEMS) return `${key} can have at most ${MAX_ITEMS} items`;

    const ids = new Set<string>();
    const names = new Set<string>();
    for (const raw of list) {
      const entry = raw as Record<string, unknown> | null;
      const id = entry?.id;
      if (typeof id !== 'string' || id.length === 0 || id.length > MAX_ID) {
        return `${key}: each item needs a non-empty id (max ${MAX_ID} characters)`;
      }
      const name = typeof entry?.name === 'string' ? entry.name.trim() : '';
      if (name.length === 0 || name.length > MAX_NAME) {
        return `${key}: each item needs a name of 1-${MAX_NAME} characters`;
      }
      if (ids.has(id)) return `${key}: duplicate id "${id}"`;
      const lower = name.toLowerCase();
      if (names.has(lower)) return `${key}: duplicate name "${name}"`;
      ids.add(id);
      names.add(lower);
    }
  }
  return null;
}
