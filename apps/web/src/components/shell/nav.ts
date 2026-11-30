import {
  ArrowLeftRight,
  ChartPie,
  FileUp,
  Landmark,
  ListChecks,
  PiggyBank,
  ReceiptText,
  Tags,
  type LucideIcon,
} from 'lucide-react';

export interface NavItem {
  href: string;
  label: string;
  icon: LucideIcon;
}

export interface NavGroup {
  label: string;
  items: NavItem[];
}

export const NAV_GROUPS: NavGroup[] = [
  {
    label: 'Overview',
    items: [
      { href: '/reports', label: 'Reports', icon: ChartPie },
      { href: '/budgets', label: 'Budgets', icon: PiggyBank },
    ],
  },
  {
    label: 'Money',
    items: [
      { href: '/accounts', label: 'Accounts', icon: Landmark },
      { href: '/transactions', label: 'Transactions', icon: ReceiptText },
      { href: '/transfers', label: 'Transfers', icon: ArrowLeftRight },
    ],
  },
  {
    label: 'Setup',
    items: [
      { href: '/import', label: 'Import', icon: FileUp },
      { href: '/categories', label: 'Categories', icon: Tags },
      { href: '/rules', label: 'Rules', icon: ListChecks },
    ],
  },
];
