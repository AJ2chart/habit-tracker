/** Séance créée depuis « Ajouter une étape » (lot 57e2) : la routine l'ajoute en réapparaissant, c'est elle qui a ses étapes. */
let created: string | null = null;
export const stepOnReturn = (programId: string) => {
  created = programId;
};
/** Rendue une seule fois. */
export const takeStep = () => {
  const id = created;
  created = null;
  return id;
};
