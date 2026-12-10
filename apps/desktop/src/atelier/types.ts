export type MeasurementUnit = 'cm' | 'in';

export type PickupStatus = 'IN_PROGRESS' | 'READY_FOR_PICKUP' | 'PICKED_UP';

export type PaymentKind = 'DEPOSIT' | 'INSTALLMENT' | 'BALANCE' | 'ADJUSTMENT';

export type PaymentMethod = 'MPESA' | 'CASH' | 'BANK_TRANSFER' | 'CARD';

export interface CustomMeasurement {
  id: string;
  label: string;
  value: string;
}

export interface UpperBodyMeasurements {
  bust: string;
  underbust: string;
  waist: string;
  shoulderWidth: string;
  acrossBack: string;
  acrossChest: string;
  bustPoint: string;
  neck: string;
  armhole: string;
  sleeveLength: string;
  bicep: string;
  wrist: string;
  bodiceLength: string;
  backLength: string;
}

export interface LowerBodyMeasurements {
  highHip: string;
  fullHip: string;
  waistToHip: string;
  thigh: string;
  knee: string;
  calf: string;
  ankle: string;
  inseam: string;
  outseam: string;
  crotchRise: string;
  skirtDressLength: string;
}

export interface InspoPhoto {
  id: string;
  name: string;
  dataUrl: string;
  addedAt: string;
}

export interface PaymentEntry {
  id: string;
  amount: number;
  paidAt: string; // YYYY-MM-DD
  kind: PaymentKind;
  method: PaymentMethod;
  reference: string;
  createdAt: string;
}

export interface AtelierRecord {
  id: string;
  clientName: string;
  clientPhone: string;
  pickupDate: string; // YYYY-MM-DD
  pickupStatus: PickupStatus;
  pickedUpAt: string | null; // YYYY-MM-DD
  clothType: string;
  materialType: string;
  materialDetails: string;
  inspoPhotos: InspoPhoto[];
  measurementUnit: MeasurementUnit;
  upperBody: UpperBodyMeasurements;
  lowerBody: LowerBodyMeasurements;
  customUpper: CustomMeasurement[];
  customLower: CustomMeasurement[];
  totalAmount: number;
  expectedDeposit: number;
  depositPaid: boolean;
  depositPaidAt: string | null; // YYYY-MM-DD
  payments: PaymentEntry[];
  notes: string;
  createdAt: string;
  updatedAt: string;
}

export interface PaymentSummary {
  totalAmount: number;
  expectedDeposit: number;
  totalPaid: number;
  balance: number;
  progressPercent: number;
  depositPaid: boolean;
  depositPaidAt: string | null;
}

export const UPPER_BODY_FIELDS: ReadonlyArray<{
  key: keyof UpperBodyMeasurements;
  label: string;
  hint: string;
}> = [
  { key: 'bust', label: 'Bust', hint: 'Fullest part of chest' },
  { key: 'underbust', label: 'Underbust', hint: 'Directly under bust' },
  { key: 'waist', label: 'Waist', hint: 'Natural waistline' },
  { key: 'shoulderWidth', label: 'Shoulder Width', hint: 'Tip to tip across back' },
  { key: 'acrossBack', label: 'Across Back', hint: 'Armhole to armhole' },
  { key: 'acrossChest', label: 'Across Chest', hint: 'Front armhole to armhole' },
  { key: 'bustPoint', label: 'Bust Point / Apex', hint: 'Shoulder to apex' },
  { key: 'neck', label: 'Neck', hint: 'Base of neck' },
  { key: 'armhole', label: 'Armhole', hint: 'Around shoulder joint' },
  { key: 'sleeveLength', label: 'Sleeve Length', hint: 'Shoulder tip to wrist' },
  { key: 'bicep', label: 'Upper Arm / Bicep', hint: 'Fullest upper arm' },
  { key: 'wrist', label: 'Wrist', hint: 'Around wrist bone' },
  { key: 'bodiceLength', label: 'Bodice Front Length', hint: 'Shoulder to waist' },
  { key: 'backLength', label: 'Back Length', hint: 'Nape to natural waist' },
];

export const LOWER_BODY_FIELDS: ReadonlyArray<{
  key: keyof LowerBodyMeasurements;
  label: string;
  hint: string;
}> = [
  { key: 'highHip', label: 'High Hip', hint: '3–4 in below waist' },
  { key: 'fullHip', label: 'Full Hip / Seat', hint: 'Fullest part of hips' },
  { key: 'waistToHip', label: 'Waist to Hip', hint: 'Side drop length' },
  { key: 'thigh', label: 'Thigh', hint: 'Fullest upper thigh' },
  { key: 'knee', label: 'Knee', hint: 'Around kneecap' },
  { key: 'calf', label: 'Calf', hint: 'Fullest lower leg' },
  { key: 'ankle', label: 'Ankle', hint: 'Trouser hem opening' },
  { key: 'inseam', label: 'Inseam', hint: 'Inner leg to ankle' },
  { key: 'outseam', label: 'Outseam / Trouser Length', hint: 'Waist to hem' },
  { key: 'crotchRise', label: 'Rise / Crotch Depth', hint: 'Seated waist to chair' },
  { key: 'skirtDressLength', label: 'Skirt / Dress Length', hint: 'Waist or shoulder to hem' },
];

export const CLOTH_TYPE_PRESETS = [
  'Evening Gown',
  'Cocktail Dress',
  'Kitenge Dress',
  'Bridal Gown',
  'Official Blazer & Trousers',
  'Two-Piece Skirt Suit',
  'Jumpsuit',
  'Maxi Dress',
  'Wrap Dress',
  'Blouse / Top',
] as const;

export const MATERIAL_TYPE_PRESETS = [
  'Silk Satin',
  'Ankara / Kitenge',
  'French Lace',
  'Crepe',
  'Chiffon',
  'Velvet',
  'Organza',
  'Cotton Poplin',
  'Linen',
  'Tulle',
  'Brocade',
  'Wool Suiting',
] as const;

export type AtelierNavTab = 'overview' | 'clients' | 'calendar' | 'payments' | 'backup';
