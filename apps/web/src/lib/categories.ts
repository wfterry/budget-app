export interface CategoryGroup {
  id: string;
  name: string;
  archived: boolean;
  categories: { id: string; name: string; archived: boolean }[];
}

/** Flatten the category tree to "Group → Subcategory" options. */
export function flattenCategories(groups: CategoryGroup[]): { id: string; label: string }[] {
  return groups.flatMap((g) =>
    g.categories.filter((c) => !c.archived).map((c) => ({ id: c.id, label: `${g.name} → ${c.name}` })),
  );
}
