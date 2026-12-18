/**
 * Privacy guard for every text sent to an AI provider (free tiers may use inputs to
 * improve their products). Customer phone numbers, e-mails, street addresses and
 * self-introduced names are replaced by placeholders BEFORE the request leaves the
 * server. Product facts and prices are not affected. Pure and unit-tested.
 */
import type { ChatTurn } from './provider/types';

const EMAIL = /[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/g;
// Tunisian mobile/landline (8 digits, optional +216/00216, spaces/dots/dashes inside), and any 9+ digit run.
const PHONE = /(?:(?:\+|00)\s?216[\s.-]?)?(?<![\d.,])(?:\d[\s.-]?){7}\d(?![\d.,]?\d)/g;
const LONG_DIGITS = /\d{9,}/g;
// "adresse: …", "rue …", "cité …", "نهج …" until the end of the line.
const ADDRESS = /\b(?:adresse|adress|address|rue|avenue|av\.|cite|cité|route|immeuble|imm\.|appartement|appart|résidence|residence|lotissement|code postal|hay|nahj|nhej)\b[^\n]*/gi;
const ADDRESS_AR = /(^|\s)(?:العنوان|عنواني|نهج|شارع|حي|عماره|عمارة|إقامة|اقامه)\s[^\n]*/g;
// "esmi Ahmed", "je m'appelle Ahmed", "ismi …", "اسمي …" → name placeholder.
const NAME = /\b(?:esmi|ismi|asmi|je m'?appelle|mon nom est|nom\s*:|name\s*:)\s*[\p{L}'-]+(?:\s+[\p{L}'-]+)?/giu;
const NAME_AR = /(?:اسمي|إسمي)\s+\S+(?:\s+\S+)?/g;

export function redactText(text: string): string {
  return text
    .replace(EMAIL, '[EMAIL]')
    .replace(ADDRESS, '[ADRESSE]')
    .replace(ADDRESS_AR, '$1[ADRESSE]')
    .replace(NAME, '[NOM]')
    .replace(NAME_AR, '[NOM]')
    .replace(PHONE, '[TEL]')
    .replace(LONG_DIGITS, '[NUM]');
}

export function redactTurns(turns: ChatTurn[]): ChatTurn[] {
  return turns.map(t => ({ ...t, parts: t.parts.map(p => (p.type === 'text' ? { ...p, text: redactText(p.text) } : p)) }));
}
