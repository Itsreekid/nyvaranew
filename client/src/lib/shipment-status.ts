const aliases = new Map([
  ['livré', 'delivered'], ['livrée', 'delivered'], ['livre', 'delivered'], ['livree', 'delivered'],
  ['retourné', 'returned'], ['retournée', 'returned'], ['retour', 'returned'],
  ['emballé', 'packed'], ['emballée', 'packed'], ['au dépôt', 'in-depot'],
  ['en livraison', 'in-delivery'], ['expédiée', 'shipped'], ['en attente', 'pending'],
  ['refusé', 'refused'], ['annulé', 'cancelled'], ['annulée', 'cancelled'], ['canceled', 'cancelled'],
]);

export function shipmentStatus(raw?: string | null) {
  const code = raw?.trim().toLowerCase().replaceAll('_', '-') || 'pending';
  return aliases.get(code) ?? code;
}

export const returnStatuses = new Set([
  'return-stock', 'received-return', 'return-in-transfer', 'final-return', 'returned', 'rejected', 'refused',
]);

export function syncWarning({ missing, invalid, conflicts }: { missing: number; invalid: number; conflicts: number }) {
  return [
    missing && `Colis introuvables dans la réponse Cosmos : ${missing}`,
    invalid && `Statuts absents ou références ambiguës : ${invalid}`,
    conflicts && `Commandes modifiées pendant la vérification : ${conflicts}`,
  ].filter(Boolean).join(' · ');
}

export const finalStatuses = ['delivered', 'final-return', 'received-return', 'returned', 'cancelled'];
export const finalStatusCodes = [...finalStatuses, ...Array.from(aliases)
  .filter(([, code]) => finalStatuses.includes(code)).map(([alias]) => alias)];
