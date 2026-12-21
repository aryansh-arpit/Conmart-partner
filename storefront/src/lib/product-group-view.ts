export type GroupMemberView = {
  productId: number;
  slug: string;
  name: string;
  options: Record<string, string>;
  swatchHex: string | null;
  sortOrder: number;
  pricePaise: number;
  comparePaise: number | null;
  qty: number;
  image: string | null;
};

export type ProductGroupView = {
  id: number;
  slug: string;
  name: string;
  brand: string;
  axes: string[];
  members: GroupMemberView[];
};

export function findGroupMember(group: ProductGroupView, selected: Record<string, string>, preferredId?: number): GroupMemberView | undefined {
  const keys = group.axes.length ? group.axes : Object.keys(selected);
  const matches = group.members.filter((member) => keys.every((axis) => !selected[axis] || (member.options[axis] || "") === selected[axis]));
  return matches.find((member) => member.productId === preferredId) || matches.find((member) => member.qty > 0) || matches[0];
}

export function groupOptionAvailable(group: ProductGroupView, selected: Record<string, string>, axis: string, value: string): boolean {
  const trial = { ...selected, [axis]: value };
  return group.members.some((member) => group.axes.every((key) => !trial[key] || (member.options[key] || "") === trial[key]));
}

export function groupSiblingHrefs(group: ProductGroupView, currentProductId: number): string[] {
  return [...new Set(group.members.filter((member) => member.slug && member.productId !== currentProductId).map((member) => `/p/${member.slug}`))];
}
