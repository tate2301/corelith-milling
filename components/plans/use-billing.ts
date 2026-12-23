"use client";

import { useQuery } from "@tanstack/react-query";

import { fetchBillingPreferences } from "@/lib/preferences/api";

/**
 * The workspace's subscription, charges and payment history, as Plans reads
 * them. The same query Billing always was, under the same key, so the two
 * surfaces never show different numbers for one bill.
 */
export function useBillingPreferences() {
  return useQuery({ queryKey: ["preferences", "billing"], queryFn: fetchBillingPreferences });
}