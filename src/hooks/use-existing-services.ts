'use client';

import { useEffect, useState } from 'react';
import { getServices } from '@/services/firebase';
import { AVAILABLE_SERVICES } from '@/lib/invoice-services-catalog';

export interface ExistingServiceOption {
  id: string;
  name: string;
  description?: string;
  defaultRate: number;
  defaultFrequency?: string;
}

const FALLBACK_SERVICE_OPTIONS: ExistingServiceOption[] = AVAILABLE_SERVICES
  .filter((s) => {
    const code = String(s.code || s.itemName || '').trim().toLowerCase();
    return code && code !== 'custom service';
  })
  .map((s) => ({
    id: s.itemId,
    name: String(s.code || s.itemName).trim(),
    description: s.netsuiteItemName && s.netsuiteItemName !== s.code ? s.netsuiteItemName : undefined,
    defaultRate: Number(s.defaultRate ?? 0),
    defaultFrequency: s.defaultFrequency,
  }));

let cachedServicesPromise: Promise<ExistingServiceOption[]> | null = null;
let cachedServicesResult: ExistingServiceOption[] | null = null;

function normalizeAndSortServices(rawList: any[]): ExistingServiceOption[] {
  const byName = new Map<string, ExistingServiceOption>();

  for (const s of rawList) {
    const name = String(s.code || s.name || s.netsuiteItemName || s.itemName || s.id || '').trim();
    if (!name || name.toLowerCase() === 'custom service') continue;

    const key = name.toLowerCase();
    const itemName = String(s.netsuiteItemName || s.itemName || s.description || '').trim();
    const description = itemName && itemName.toLowerCase() !== key ? itemName : undefined;
    const defaultRate = Number(s.basePrice ?? s.defaultRate ?? 0);

    if (!byName.has(key)) {
      byName.set(key, {
        id: String(s.id || s.itemId || name),
        name,
        description,
        defaultRate: Number.isFinite(defaultRate) ? defaultRate : 0,
        defaultFrequency: typeof s.defaultFrequency === 'string' ? s.defaultFrequency : undefined,
      });
    }
  }

  return Array.from(byName.values()).sort((a, b) =>
    a.name.localeCompare(b.name, undefined, { numeric: true, sensitivity: 'base' })
  );
}

async function loadExistingServicesOnce(): Promise<ExistingServiceOption[]> {
  if (cachedServicesResult) return cachedServicesResult;
  if (!cachedServicesPromise) {
    cachedServicesPromise = getServices()
      .then((services) => {
        const normalized = normalizeAndSortServices(services || []);
        const result = normalized.length > 0 ? normalized : normalizeAndSortServices(FALLBACK_SERVICE_OPTIONS);
        cachedServicesResult = result;
        return result;
      })
      .catch((err) => {
        console.warn('[useExistingServices] Failed to load Firestore services, using fallback catalog:', err);
        cachedServicesPromise = null;
        return normalizeAndSortServices(FALLBACK_SERVICE_OPTIONS);
      });
  }
  return cachedServicesPromise;
}

/**
 * Loads all active, non-legacy services from the Firestore `services` catalog
 * (falling back to the standard NetSuite service catalog if unavailable).
 */
export function useExistingServices() {
  const [services, setServices] = useState<ExistingServiceOption[]>(
    () => cachedServicesResult || normalizeAndSortServices(FALLBACK_SERVICE_OPTIONS)
  );
  const [loading, setLoading] = useState<boolean>(!cachedServicesResult);

  useEffect(() => {
    let active = true;
    loadExistingServicesOnce().then((list) => {
      if (!active) return;
      setServices(list);
      setLoading(false);
    });
    return () => {
      active = false;
    };
  }, []);

  return { services, loading };
}
