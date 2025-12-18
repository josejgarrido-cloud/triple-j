
export type Currency = 'BS' | 'USD';

export interface EntryItem {
  id: string;
  label: string;
  currency: Currency;
  value: number;
  isAutoCalculated?: boolean;
}

export interface PaymentMethod {
  id: string;
  label: string;
  currency: Currency;
  isDeduction: boolean;
  value: number;
}

export interface PettyCashState {
  bsBase: number;
  bsFinal: number;
  usdBase: number;
  usdFinal: number;
}

export interface Worker {
  id: string;
  name: string;
  dailyRate: number;
}

export interface WorkerBalance {
  workerId: string;
  daysWorked: number;
  accumulatedDebt: number; 
  accumulatedCommission: number;
}

export interface InventoryItem {
  id: string;
  label: string;
  unitPrice: number;
  initialStock: number;
  finalStock: number;
  currency: Currency;
}

export interface TripletaStat {
  id: string;
  label: string;
  opened: number;
  ticketsSold: number;
  completed: number;
  commissionPerUnit: number;
  betAmountPerUnit: number;
}

export interface ClosureMetadata {
  date: string;
  cashierIds: string[];
  tripleteraId: string;
  openingTime: string; // Manual input
  closingTime: string; // Manual input
  ticketsPaid: number; // Manual input
  ticketsVoided: number; // Manual input
  tripletaCommissionRate: number; 
  tripletaBetAmount: number;
}

export interface ClosureState {
  exchangeRate: number;
  metadata: ClosureMetadata;
  pettyCash: PettyCashState;
  incomes: EntryItem[];
  expenses: EntryItem[];
  payments: PaymentMethod[];
  inventory: InventoryItem[];
  tripletaStats: TripletaStat[];
}

export interface SummaryData {
  totalIncomeBs: number;
  totalIncomeUSD: number;
  totalExpenseBs: number;
  totalExpenseUSD: number;
  tripletaSalesUSD: number;
  tripletaCommissionUSD: number; 
  tripleteraPayableCommissionUSD: number; 
  pettyCashUsageBs: number;
  pettyCashUsageUSD: number;
  netIncomeUSD: number;
  totalPaymentsUSD: number;
  differenceUSD: number;
  tripletaBetAmountUSD: number;
  totalBackingBetsUSD: number;
}

export interface ClosureRecord {
  id: string;
  state: ClosureState;
  originalState?: ClosureState;
  summary: SummaryData;
  timestamp: string;
  verifiedAt?: string;
}
