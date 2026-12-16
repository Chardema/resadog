import type { BalanceMandateTerms } from "@/lib/payment-plan";
import type { PriceLine, Species } from "@/lib/pricing";
import type { AppServiceType } from "@/lib/services";

export interface Pet {
  id: string;
  name: string;
  breed: string | null;
  species: Species;
  age?: number | null;
  birthDate?: string | null;
  birthDateProofUrl?: string | null;
  birthDateProofKey?: string | null;
  birthDateVerifiedAt?: string | null;
  weight?: number | null;
  gender?: string | null;
  spayedNeutered?: boolean | null;
  medicalInfo?: string | null;
  behaviorNotes?: string | null;
  feedingSchedule?: string | null;
  medications?: string | null;
  vetInfo?: string | null;
  emergencyContact?: string | null;
}

export type VisitSlot = {
  date: string;
  startTime: string;
  duration: number;
};

export type DateConfig = {
  startDate: string;
  endDate: string;
  startTime: string;
  endTime: string;
  visitSlots: VisitSlot[];
};

export type BookingFormData = {
  petIds: string[];
  serviceType: AppServiceType;
  notes: string;
  promoCode: string;
  serviceAddress: string;
  // Default dates
  startDate: string;
  endDate: string;
  startTime: string;
  endTime: string;
};

export type ServerDepositPlan = {
  formKey: string;
  bookingIds: string[];
  terms: BalanceMandateTerms;
};

export type DisplayPriceLine = PriceLine & {
  unitPrice?: number;
  quantity?: number;
  total?: number;
  dateKeys?: string[];
};
