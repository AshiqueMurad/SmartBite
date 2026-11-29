"use client";

import { useEffect, useMemo, useSyncExternalStore } from "react";
import { FoodPreferencesClient } from "@/lib/food-preferences-client";

export function useFoodPreferences(userId: string | null) {
  const client = useMemo(() => new FoodPreferencesClient(userId), [userId]);
  const state = useSyncExternalStore(client.subscribe, client.getSnapshot, client.getServerSnapshot);
  useEffect(() => {
    void client.load();
    return () => client.dispose();
  }, [client]);
  return { client, state };
}
