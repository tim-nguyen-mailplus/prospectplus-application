'use client'

import React, { useEffect, useState, useMemo } from 'react'
import { firestore } from '@/lib/firebase'
import { Operator } from '@/lib/types'
import { collection, getDocs, addDoc, serverTimestamp, query, where, documentId, orderBy, limit } from 'firebase/firestore'
import { getQuickDateRange } from '@/lib/utils'
import { useAuth } from '@/hooks/use-auth'
import { useExportAccess } from '@/hooks/use-export-access'
import { ExportRestrictedBanner, ExportRequestDialog } from '@/components/shared/export-request-dialog'
import { isFranchiseeRole, getActiveFranchiseeForUser, isCustomerLinkedToLoggedInFranchisee } from '@/lib/lead-permissions'
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table'
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from '@/components/ui/card'
import { AnimatedMetric } from '@/components/ui/animated-number'
import { Badge } from '@/components/ui/badge'
import { Input } from '@/components/ui/input'
import { MultiSelectCombobox } from '@/components/ui/multi-select-combobox'
import { Loader, FullScreenLoader } from '@/components/ui/loader'
import { Button } from '@/components/ui/button'
import { Checkbox } from '@/components/ui/checkbox'
import { Switch } from '@/components/ui/switch'
import { ChevronDown, ChevronRight, Package, Truck, ExternalLink, RefreshCw, Download, Copy, PlusCircle, Clock, CheckCircle2, RotateCcw } from 'lucide-react'
import Link from 'next/link'
import { toast } from 'sonner'
import { useStagedFilters } from '@/hooks/use-staged-filters'
import { ApplyFiltersButton, onFilterKeyDown } from '@/components/ui/apply-filters-button'
import { PageHeader } from '@/components/ui/page-header'
import { SearchableSelect } from '@/components/ui/searchable-select'

interface Scan {
  id: number;
  scan_type: string;
  courier: string;
  updated_at: string;
  receiver_name?: string;
  receiver_suburb?: string;
  futile_reason?: string;
  customer_ns_id?: string;
  email?: string;
  post_code?: string;
  state?: string;
  address1?: string;
  address2?: string;
  phone?: string;
  delivery_speed?: string;
  product_type?: string;
  depot_id?: string;
  delivery_zone?: string;
  operator_ns_id?: string;
  connote_number?: string;
}

interface PackageRecord {
  code: string;
  manifested_at: string | null;
  weight: string;
  order_number: string;
  connote_number?: string;
  connote_numbers?: string[];
  sync_date: string;
  scans: Scan[];
  real_time_status?: { 
    status: string; 
    updated_at: string; 
    delivered: boolean;
    estimated_delivery_date?: string | null;
    last_location?: string | null;
  };
  operator_ns_id?: string;
}

const parseDateString = (dateStr: string) => {
  if (!dateStr) return new Date(NaN);
  if (typeof dateStr !== 'string') return new Date(dateStr);
  
  if (dateStr.match(/^\d{2}-\d{2}-\d{4}/)) {
    const [dd, mm, yyyy] = dateStr.split('T')[0].split(' ')[0].split('-');
    return new Date(`${yyyy}-${mm}-${dd}T00:00:00`);
  }
  
  if (dateStr.match(/^\d{2}\/\d{2}\/\d{4}/)) {
    const [dd, mm, yyyy] = dateStr.split(' ')[0].split('/');
    return new Date(`${yyyy}-${mm}-${dd}T00:00:00`);
  }

  return new Date(dateStr);
}

const getBadgeColor = (type: string) => {
  const t = type.toLowerCase();
  if (t.includes('futile')) return 'bg-red-50 text-red-700 border-red-200 hover:bg-red-100';
  if (t.includes('lodgement')) return 'bg-green-50 text-green-700 border-green-200 hover:bg-green-100';
  if (t.includes('pickup')) return 'bg-orange-50 text-orange-700 border-orange-200 hover:bg-orange-100';
  return 'bg-blue-50 text-blue-700 border-blue-200 hover:bg-blue-100';
}

export const isMissingRealTimeStatus = (pkg: PackageRecord) => {
  if (!pkg.real_time_status || !pkg.real_time_status.status) return true;
  const statusLower = pkg.real_time_status.status.toLowerCase();
  return statusLower.includes('shipping information approved by australia post') || statusLower.includes('shipping information approved');
};

export function ScansClient() {
  const exportAccess = useExportAccess('marketing_scans', 'Scans')
  const { userProfile } = useAuth()
  const isFranchisee = isFranchiseeRole(userProfile)
  const [packages, setPackages] = useState<PackageRecord[]>([])
  const [companyMap, setCompanyMap] = useState<Record<string, {
    id: string;
    name: string;
    franchisee?: string;
    franchisee_id?: string | number;
    franchiseeId?: string | number;
    franchiseeInternalId?: string | number;
    linkedFranchisees?: any[];
    prospectPlusId?: string;
    entityId?: string;
  }>>({})
  const [operatorMap, setOperatorMap] = useState<Record<string, Operator>>({})
  const [partnerLocationMap, setPartnerLocationMap] = useState<Record<string, { id: string, name: string }>>({})
  const [loading, setLoading] = useState(true)
  const [statusLoading, setStatusLoading] = useState<Record<string, boolean>>({})
  const [expandedRows, setExpandedRows] = useState<Set<string>>(new Set())
  const {
    draftFilters,
    appliedFilters,
    updateDraftFilter,
    applyFilters,
    resetFilters,
    hasUnappliedFilters,
    hasActiveFilters,
  } = useStagedFilters({
    filterBarcode: '',
    filterCustomer: '',
    filterUnlinked: false,
    filterMissingStatus: false,
    filterNotDelivered: false,
    filterDate: '',
    filterDateRange: 'all',
    filterRecipient: '',
    filterConnoteNumber: '',
    selectedSpeed: [] as string[],
    selectedScanType: [] as string[],
    selectedCourier: [] as string[],
    selectedFranchise: [] as string[],
    selectedProductType: [] as string[],
    fetchLimit: 5000,
  })
  const [selectedBarcodes, setSelectedBarcodes] = useState<Set<string>>(new Set())
  const [currentPage, setCurrentPage] = useState(1)
  const itemsPerPage = 100

  useEffect(() => {
    if (typeof window !== 'undefined') {
      const params = new URLSearchParams(window.location.search);
      const barcode = params.get('barcode');
      if (barcode) {
        applyFilters((prev) => ({ ...prev, filterBarcode: barcode }));
      }
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Reset pagination when applied filters change
  useEffect(() => {
    setCurrentPage(1)
  }, [appliedFilters])

  useEffect(() => {
    async function fetchData() {
      setLoading(true)
      try {
        let pkgs: PackageRecord[] = [];
        
        if (appliedFilters.filterBarcode.trim()) {
          // Query by barcode
          const q = query(
            collection(firestore, 'packages'),
            where('code', '==', appliedFilters.filterBarcode.trim())
          )
          const snap = await getDocs(q)
          pkgs = snap.docs.map(doc => doc.data() as PackageRecord)
        } else if (appliedFilters.filterConnoteNumber.trim()) {
          // Query by connote number
          const q = query(
            collection(firestore, 'packages'),
            where('connote_numbers', 'array-contains', appliedFilters.filterConnoteNumber.trim())
          )
          const snap = await getDocs(q)
          pkgs = snap.docs.map(doc => doc.data() as PackageRecord)
        } else {
          // Date range filters
          const rangeNameMap: Record<string, string> = {
            today: 'Today',
            yesterday: 'Yesterday',
            this_week: 'This Week',
            last_week: 'Last Week',
            this_month: 'This Month',
            last_month: 'Last Month',
          };
          
          let actualStart: Date;
          let actualEnd: Date | null = null;
          const now = new Date();

          if (appliedFilters.filterDateRange !== 'all' && appliedFilters.filterDateRange !== 'custom') {
            const mappedName = rangeNameMap[appliedFilters.filterDateRange];
            if (mappedName) {
              const range = getQuickDateRange(mappedName);
              actualStart = range.from;
            } else {
              actualStart = new Date(now.getFullYear(), now.getMonth() - 1, 1);
            }
          } else if (appliedFilters.filterDateRange === 'custom' && appliedFilters.filterDate) {
            const startD = new Date(`${appliedFilters.filterDate}T00:00:00.000Z`);
            startD.setDate(startD.getDate() - 1); // 1-day margin before for AEST/UTC offset
            actualStart = startD;
            const endD = new Date(`${appliedFilters.filterDate}T23:59:59.999Z`);
            endD.setDate(endD.getDate() + 1); // 1-day margin after for AEST/UTC offset
            actualEnd = endD;
          } else {
            // Default/All: Fetch last 6 months to prevent crashing while showing historical data
            actualStart = new Date(now.getFullYear(), now.getMonth() - 6, 1);
          }

          // Shifting start date back by 30 days buffer ONLY for preset date ranges
          const queryStart = new Date(actualStart);
          if (appliedFilters.filterDateRange !== 'all' && appliedFilters.filterDateRange !== 'custom') {
            queryStart.setDate(queryStart.getDate() - 30);
          }

          if (isFranchisee && userProfile) {
            const activeFranchisee = getActiveFranchiseeForUser(userProfile);
            const targetFranName = (activeFranchisee.name || '').trim();
            const queryStartIso = queryStart.toISOString();
            const actualEndIso = actualEnd ? actualEnd.toISOString() : null;

            const pkgMap = new Map<string, PackageRecord>();
            const pkgQueryPromises: Promise<void>[] = [];

            if (targetFranName) {
              pkgQueryPromises.push(
                getDocs(
                  query(
                    collection(firestore, 'packages'),
                    where('franchisee_name', '==', targetFranName),
                    limit(appliedFilters.fetchLimit)
                  )
                ).then(snap => {
                  snap.docs.forEach(doc => {
                    const data = doc.data() as PackageRecord;
                    const latestScan = (data as any).latest_scan_at || data.sync_date || '';
                    if (latestScan && latestScan < queryStartIso) return;
                    if (actualEndIso && latestScan && latestScan > actualEndIso) return;
                    pkgMap.set(doc.id, data);
                  });
                }).catch(() => {})
              );

              pkgQueryPromises.push(
                getDocs(
                  query(
                    collection(firestore, 'companies'),
                    where('franchisee', '==', targetFranName)
                  )
                ).then(async compSnap => {
                  const customerNames: string[] = [];
                  compSnap.docs.forEach(doc => {
                    const d = doc.data();
                    if (d.companyName && isCustomerLinkedToLoggedInFranchisee(d, userProfile)) {
                      customerNames.push(d.companyName);
                    }
                  });
                  const chunkPromises: Promise<void>[] = [];
                  for (let i = 0; i < customerNames.length; i += 30) {
                    const chunk = customerNames.slice(i, i + 30);
                    if (chunk.length === 0) continue;
                    let cq = query(
                      collection(firestore, 'packages'),
                      where('customer_name', 'in', chunk),
                      where('latest_scan_at', '>=', queryStartIso)
                    );
                    if (actualEndIso) {
                      cq = query(cq, where('latest_scan_at', '<=', actualEndIso));
                    }
                    cq = query(cq, orderBy('latest_scan_at', 'desc'), limit(appliedFilters.fetchLimit));
                    chunkPromises.push(
                      getDocs(cq).then(snap => {
                        snap.docs.forEach(doc => {
                          pkgMap.set(doc.id, doc.data() as PackageRecord);
                        });
                      }).catch(() => {})
                    );
                  }
                  await Promise.all(chunkPromises);
                }).catch(() => {})
              );
            }

            await Promise.all(pkgQueryPromises);
            pkgs = Array.from(pkgMap.values())
              .sort((a, b) => {
                const aTime = (a as any).latest_scan_at || a.sync_date || '';
                const bTime = (b as any).latest_scan_at || b.sync_date || '';
                return bTime.localeCompare(aTime);
              })
              .slice(0, appliedFilters.fetchLimit);
          } else {
            let q = query(
              collection(firestore, 'packages'),
              where('latest_scan_at', '>=', queryStart.toISOString())
            );

            if (actualEnd) {
              q = query(q, where('latest_scan_at', '<=', actualEnd.toISOString()));
            }
            
            // Order by latest_scan_at and limit
            q = query(q, orderBy('latest_scan_at', 'desc'), limit(appliedFilters.fetchLimit));
            
            const snap = await getDocs(q)
            pkgs = snap.docs.map(doc => doc.data() as PackageRecord)
          }
        }
        
        // Direct Barcode Query Fallback (from URL search param if outside date range)
        let searchBarcode: string | null = null;
        if (typeof window !== 'undefined') {
          const params = new URLSearchParams(window.location.search);
          searchBarcode = params.get('barcode');
        }
        if (searchBarcode) {
          const hasBarcode = pkgs.some(p => p.code?.toLowerCase() === searchBarcode?.toLowerCase())
          if (!hasBarcode) {
            const barcodeQ = query(
              collection(firestore, 'packages'),
              where('code', '==', searchBarcode)
            )
            const barcodeSnap = await getDocs(barcodeQ)
            if (!barcodeSnap.empty) {
              const extraPkgs = barcodeSnap.docs.map(doc => doc.data() as PackageRecord)
              pkgs = [...extraPkgs, ...pkgs]
            }
          }
        }

        const pLocMap: Record<string, { id: string, name: string }> = {}
        const pLocSnap = await getDocs(collection(firestore, 'partner_locations'))
        pLocSnap.docs.forEach((doc: any) => {
          const data = doc.data()
          if (data.internalId || doc.id) {
             const key = String(data.internalId || doc.id)
             pLocMap[key] = { id: doc.id, name: data.name || 'Unknown Location' }
          }
        })

        // Resolve companies, leads, and operators before finishing loading so franchisee scoping is immediate
        const uniqueNsIds = new Set<string>();
        const uniqueOpIds = new Set<string>();

        pkgs.forEach(pkg => {
          let customerNsId = (pkg as any).customer_ns_id;
          if (!customerNsId && pkg.scans && pkg.scans.length > 0) {
            const scanWithNsId = pkg.scans.find(s => s.customer_ns_id);
            if (scanWithNsId) customerNsId = scanWithNsId.customer_ns_id;
          }
          if (customerNsId) {
            uniqueNsIds.add(String(customerNsId));
          }

          let operatorNsId = pkg.operator_ns_id;
          if (!operatorNsId && pkg.scans && pkg.scans.length > 0) {
            const scanWithOpNsId = pkg.scans.find(s => s.operator_ns_id);
            if (scanWithOpNsId) operatorNsId = scanWithOpNsId.operator_ns_id;
          }
          if (operatorNsId) {
            uniqueOpIds.add(operatorNsId);
          }
        });

        const nsIdArray = Array.from(uniqueNsIds);
        const opIdArray = Array.from(uniqueOpIds);

        if (nsIdArray.length > 0 || opIdArray.length > 0) {
          try {
            const companyPromises = [];
            const leadPromises = [];
            const operatorPromises = [];

            const queryTerms: (string | number)[] = [];
            nsIdArray.forEach(id => {
              queryTerms.push(id);
              const num = Number(id);
              if (!isNaN(num) && String(num) === id) {
                queryTerms.push(num);
              }
            });

            for (let i = 0; i < queryTerms.length; i += 30) {
              const chunk = queryTerms.slice(i, i + 30);
              companyPromises.push(getDocs(query(collection(firestore, 'companies'), where('internalid', 'in', chunk))));
              leadPromises.push(getDocs(query(collection(firestore, 'leads'), where('internalid', 'in', chunk))));
            }

            for (let i = 0; i < opIdArray.length; i += 30) {
              const chunk = opIdArray.slice(i, i + 30);
              operatorPromises.push(getDocs(query(collection(firestore, 'operators'), where(documentId(), 'in', chunk))));
            }

            const [companySnaps, leadSnaps, operatorSnaps] = await Promise.all([
              Promise.all(companyPromises),
              Promise.all(leadPromises),
              Promise.all(operatorPromises)
            ]);

            const newCMap: Record<string, {
              id: string;
              name: string;
              franchisee?: string;
              franchisee_id?: string | number;
              franchiseeId?: string | number;
              franchiseeInternalId?: string | number;
              linkedFranchisees?: any[];
              prospectPlusId?: string;
              entityId?: string;
            }> = {};

            const processDocs = (snap: any) => {
              snap.docs.forEach((doc: any) => {
                const data = doc.data();
                const keys = [
                  data.internalid !== undefined && data.internalid !== null ? String(data.internalid) : null,
                  data.internalId !== undefined && data.internalId !== null ? String(data.internalId) : null,
                  doc.id
                ].filter(Boolean) as string[];

                keys.forEach(key => {
                  newCMap[key] = {
                    id: doc.id,
                    name: data.companyName || data.company_name || data.name || 'Unknown Company',
                    franchisee: data.franchisee || data.franchiseeName || data.franchisee_name || '',
                    franchisee_id: data.franchisee_id || data.franchiseeId || data.franchiseeInternalId || '',
                    franchiseeId: data.franchiseeId || data.franchisee_id || '',
                    franchiseeInternalId: data.franchiseeInternalId || '',
                    linkedFranchisees: data.linkedFranchisees,
                    prospectPlusId: data.prospectPlusId,
                    entityId: data.entityId,
                  };
                });
              });
            };

            companySnaps.forEach(processDocs);
            leadSnaps.forEach(processDocs);

            const newOMap: Record<string, Operator> = {};
            operatorSnaps.forEach(snap => {
              snap.docs.forEach((doc: any) => {
                const data = doc.data() as Operator;
                if (doc.id) {
                  newOMap[doc.id] = { ...data, internalId: doc.id };
                }
              });
            });

            if (Object.keys(newCMap).length > 0) {
              setCompanyMap(prev => ({ ...prev, ...newCMap }));
            }
            if (Object.keys(newOMap).length > 0) {
              setOperatorMap(prev => ({ ...prev, ...newOMap }));
            }
          } catch (metaErr) {
            console.error("Error loading package metadata:", metaErr);
          }
        }

        setPackages(pkgs)
        setPartnerLocationMap(pLocMap)
      } catch (error) {
        console.error("Error fetching scans data:", error)
      } finally {
        setLoading(false)
      }
    }

    fetchData()
  }, [appliedFilters.filterBarcode, appliedFilters.filterConnoteNumber, appliedFilters.filterDateRange, appliedFilters.filterDate, appliedFilters.fetchLimit, isFranchisee, userProfile?.activeFranchiseeId, userProfile?.franchisee])



  const toggleRow = (code: string) => {
    const newExpanded = new Set(expandedRows)
    if (newExpanded.has(code)) {
      newExpanded.delete(code)
    } else {
      newExpanded.add(code)
    }
    setExpandedRows(newExpanded)
  }

  const exportToCSV = () => {
    const grant = exportAccess.getApprovedGrant('Scans CSV');
    if (!exportAccess.canExport && !grant) {
      exportAccess.openExportRequest('Scans CSV', `${filteredPackages.length} packages`);
      return;
    }
    const headers = ['Scan Date', 'Barcode', 'Connote Number', 'Courier & Speed', 'Product Type', 'MailPlus Scan', 'Real-time Status', 'Signed Customer', 'Prospect+ ID', 'Franchisee', 'Operator', 'Receiver Details'];
    const rows = filteredPackages.map(pkg => {
      let customerNsId = null;
      if (pkg.scans && pkg.scans.length > 0) {
        const scanWithNsId = pkg.scans.find(s => s.customer_ns_id)
        if (scanWithNsId) customerNsId = scanWithNsId.customer_ns_id
      }
      const company = customerNsId ? companyMap[customerNsId] : null;
      
      let latestScan = pkg.scans?.[pkg.scans.length - 1];
      if (pkg.scans && pkg.scans.length > 0) {
        latestScan = pkg.scans.reduce((latest, current) => {
          return new Date(latest.updated_at) > new Date(current.updated_at) ? latest : current;
        }, pkg.scans[0]);
      }

      const courierSpeed = `${latestScan?.courier?.replace('_', ' ') || '-'} / ${latestScan?.delivery_speed || '-'}`;
      const recDetails = [latestScan?.receiver_suburb, latestScan?.state, latestScan?.post_code].filter(Boolean).join(', ');
      
      let operatorNsId = pkg.operator_ns_id;
      if (!operatorNsId && pkg.scans && pkg.scans.length > 0) {
        const scanWithOpNsId = pkg.scans.find(s => s.operator_ns_id);
        if (scanWithOpNsId) operatorNsId = scanWithOpNsId.operator_ns_id;
      }
      
      const operator = operatorNsId ? operatorMap[operatorNsId] : null;
      const operatorName = operator ? `${operator.givenNames} ${operator.surname}`.trim() : '-';

      return [
        latestScan ? new Date(latestScan.updated_at).toLocaleString() : '-',
        pkg.code,
        (pkg.connote_number || (pkg.scans && pkg.scans.length > 0 ? pkg.scans[pkg.scans.length - 1].connote_number : null) || '-'),
        courierSpeed,
        latestScan?.product_type || '-',
        latestScan?.scan_type || '-',
        pkg.real_time_status?.status || '-',
        company?.name || '-',
        (company as any)?.prospectPlusId || (company as any)?.entityId || '-',
        company?.franchisee || '-',
        operatorName,
        recDetails || '-'
      ].map(v => `"${String(v).replace(/"/g, '""')}"`).join(',');
    });

    const csvContent = [headers.join(','), ...rows].join('\n');
    const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.setAttribute('download', `scans_export_${new Date().toISOString().split('T')[0]}.csv`);
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
  };

  const handleCheckStatus = async (pkg: PackageRecord) => {
    setStatusLoading(prev => ({ ...prev, [pkg.code]: true }));
    try {
      const identifier = pkg.code;
      
      const res = await fetch(`/api/tracking?identifier=${identifier}&packageId=${pkg.code}`);
      if (!res.ok) throw new Error('Failed to fetch status');
      const data = await res.json();
      
      // Update package state
      setPackages(prev => prev.map(p => 
        p.code === pkg.code 
          ? { 
              ...p, 
              real_time_status: { 
                status: data.status, 
                updated_at: data.updated_at || new Date().toISOString(), 
                delivered: data.delivered,
                estimated_delivery_date: data.estimated_delivery_date,
                last_location: data.last_location
              } 
            }
          : p
      ));
    } catch (error) {
      console.error(error);
    } finally {
      setStatusLoading(prev => ({ ...prev, [pkg.code]: false }));
    }
  };

  const handleBulkCheckStatus = async () => {
    if (selectedBarcodes.size === 0) return;
    
    try {
      const barcodesArray = Array.from(selectedBarcodes);
      const jobsRef = collection(firestore, 'sync_jobs');
      
      await addDoc(jobsRef, {
        barcodes: barcodesArray,
        status: 'pending',
        total: barcodesArray.length,
        completed: 0,
        created_at: serverTimestamp(),
      });

      toast.success(`Queued real-time status sync for ${barcodesArray.length} package(s)`);
      // Deselect to prevent double click
      setSelectedBarcodes(new Set());
    } catch (error) {
      console.error("Failed to start bulk sync job:", error);
      toast.error("Failed to start bulk status sync");
    }
  };

  const getPackageCompanyInfo = (pkg: PackageRecord) => {
    let customerNsId = (pkg as any).customer_ns_id;
    if (!customerNsId && pkg.scans && pkg.scans.length > 0) {
      const scanWithNsId = pkg.scans.find(s => s.customer_ns_id);
      if (scanWithNsId) customerNsId = scanWithNsId.customer_ns_id;
    }
    const company = customerNsId ? companyMap[String(customerNsId)] : null;
    const companyName = company?.name || (pkg as any).customer_name || (pkg as any).company_name || 'Unlinked';
    const franchisee = company?.franchisee || (pkg as any).franchisee_name || (pkg as any).franchisee || 'Unassigned';
    return { company, customerNsId, companyName, franchisee };
  };

  // Scope packages strictly to customers linked to the logged-in franchisee when user is a Franchisee
  const scopedPackages = useMemo(() => {
    if (!isFranchisee) return packages;
    return packages.filter(pkg => {
      const { company, companyName, franchisee } = getPackageCompanyInfo(pkg);
      if (!companyName || companyName === 'Unlinked') return false;
      const customerRecord = company || {
        franchisee,
        franchisee_id: (pkg as any).franchisee_id || (pkg as any).franchiseeId,
      };
      return isCustomerLinkedToLoggedInFranchisee(customerRecord, userProfile);
    });
  }, [packages, companyMap, isFranchisee, userProfile]);

  const matchesCustomDate = (dateStr: string | null | undefined, targetYYYYMMDD: string) => {
    if (!dateStr) return false;
    const d = parseDateString(dateStr);
    if (isNaN(d.getTime())) return false;

    // Local YYYY-MM-DD
    const localIso = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
    if (localIso === targetYYYYMMDD) return true;

    // UTC YYYY-MM-DD
    const utcIso = `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, '0')}-${String(d.getUTCDate()).padStart(2, '0')}`;
    if (utcIso === targetYYYYMMDD) return true;

    return false;
  };

  // Compute unique options for multiselects
  const uniqueScanTypes = Array.from(new Set(scopedPackages.flatMap(p => p.scans?.map(s => s.scan_type)).filter(Boolean)))
    .map(s => ({label: s as string, value: s as string})).sort((a, b) => a.label.localeCompare(b.label));
  const uniqueCouriers = Array.from(new Set(scopedPackages.flatMap(p => p.scans?.map(s => s.courier)).filter(Boolean)))
    .map(c => ({label: (c as string).replace('_', ' '), value: c as string})).sort((a, b) => a.label.localeCompare(b.label));
  const uniqueSpeeds = Array.from(new Set(scopedPackages.flatMap(p => p.scans?.map(s => s.delivery_speed)).filter(Boolean)))
    .map(s => ({label: s as string, value: s as string})).sort((a, b) => a.label.localeCompare(b.label));
  const uniqueProductTypes = Array.from(new Set(scopedPackages.flatMap(p => p.scans?.map(s => s.product_type)).filter(Boolean)))
    .map(s => ({label: s as string, value: s as string})).sort((a, b) => a.label.localeCompare(b.label));
  const uniqueFranchisees = Array.from(new Set(scopedPackages.map(p => getPackageCompanyInfo(p).franchisee).filter(Boolean)))
    .map(f => ({label: f as string, value: f as string})).sort((a, b) => a.label.localeCompare(b.label, undefined, { numeric: true }));

  const filteredPackages = scopedPackages.filter(pkg => {
    const { companyName, franchisee } = getPackageCompanyInfo(pkg);
    const companyNameLower = companyName.toLowerCase();

    const hasExcludedScans = (p: PackageRecord) => {
      return p.scans?.some(scan => {
        const type = scan.scan_type?.toLowerCase() || '';
        return type.includes('futile') || type.includes('stockzee') || type.includes('allocate');
      }) || false;
    };

    const isLinked = companyName !== 'Unlinked';
    if (!isFranchisee && appliedFilters.filterUnlinked && isLinked) return false;
    if (appliedFilters.filterMissingStatus && !isMissingRealTimeStatus(pkg)) return false;
    if (appliedFilters.filterNotDelivered && (isMissingRealTimeStatus(pkg) || pkg.real_time_status?.status.toLowerCase().includes('delivered') || hasExcludedScans(pkg))) return false;

    if (appliedFilters.filterBarcode && (!pkg.code || typeof pkg.code !== 'string' || !pkg.code.toLowerCase().includes(appliedFilters.filterBarcode.toLowerCase()))) return false;
    if (appliedFilters.filterConnoteNumber) {
      let hasConnoteMatch = false;
      if (pkg.connote_number && typeof pkg.connote_number === 'string' && pkg.connote_number.toLowerCase().includes(appliedFilters.filterConnoteNumber.toLowerCase())) {
        hasConnoteMatch = true;
      } else if (pkg.connote_numbers && Array.isArray(pkg.connote_numbers) && pkg.connote_numbers.some((num: string) => num.toLowerCase().includes(appliedFilters.filterConnoteNumber.toLowerCase()))) {
        hasConnoteMatch = true;
      } else if (pkg.scans && Array.isArray(pkg.scans) && pkg.scans.some((s: any) => s.connote_number && typeof s.connote_number === 'string' && s.connote_number.toLowerCase().includes(appliedFilters.filterConnoteNumber.toLowerCase()))) {
        hasConnoteMatch = true;
      }
      if (!hasConnoteMatch) return false;
    }
    if (!appliedFilters.filterUnlinked && appliedFilters.filterCustomer && !companyNameLower.includes(appliedFilters.filterCustomer.toLowerCase())) return false;
    
    // Determine the latest scan for the new filters
    let latestScanFilter = pkg.scans?.[pkg.scans.length - 1];
    if (pkg.scans && pkg.scans.length > 0) {
      latestScanFilter = pkg.scans.reduce((latest, current) => {
        return new Date(latest.updated_at) > new Date(current.updated_at) ? latest : current;
      }, pkg.scans[0]);
    }

    if (!pkg.scans || pkg.scans.length === 0) {
      return false; // Skip packages without scan events
    }

    const checkDate = (dateStr: string) => {
      if (!dateStr) return false;
      const d = parseDateString(dateStr);
      if (isNaN(d.getTime())) return false;

      const rangeNameMap: Record<string, string> = {
        today: 'Today',
        yesterday: 'Yesterday',
        this_week: 'This Week',
        last_week: 'Last Week',
        this_month: 'This Month',
        last_month: 'Last Month',
      };

      if (appliedFilters.filterDateRange !== 'all' && appliedFilters.filterDateRange !== 'custom') {
        const mappedName = rangeNameMap[appliedFilters.filterDateRange];
        if (mappedName) {
          const range = getQuickDateRange(mappedName);
          if (range && range.from && range.to) {
            const scanTime = d.getTime();
            return scanTime >= range.from.getTime() && scanTime <= range.to.getTime();
          }
        }
      }
      return true;
    };

    if (appliedFilters.filterDateRange !== 'all') {
      if (appliedFilters.filterDateRange === 'custom' && appliedFilters.filterDate) {
        const hasMatchingScan = pkg.scans?.some(scan => matchesCustomDate(scan.updated_at, appliedFilters.filterDate));
        const hasMatchingSync = matchesCustomDate(pkg.sync_date, appliedFilters.filterDate);
        if (!hasMatchingScan && !hasMatchingSync) return false;
      } else {
        const hasMatchingScan = pkg.scans?.some(scan => checkDate(scan.updated_at));
        if (!hasMatchingScan) return false;
      }
    }

    if (appliedFilters.filterRecipient && latestScanFilter) {
      const rec = appliedFilters.filterRecipient.toLowerCase();
      const rName = latestScanFilter.receiver_name?.toLowerCase() || '';
      const rSub = latestScanFilter.receiver_suburb?.toLowerCase() || '';
      const rState = latestScanFilter.state?.toLowerCase() || '';
      const rPost = latestScanFilter.post_code?.toLowerCase() || '';
      if (!rName.includes(rec) && !rSub.includes(rec) && !rState.includes(rec) && !rPost.includes(rec)) return false;
    }

    if (appliedFilters.selectedSpeed.length > 0 && (!latestScanFilter?.delivery_speed || !appliedFilters.selectedSpeed.includes(latestScanFilter.delivery_speed))) return false;
    if (appliedFilters.selectedScanType.length > 0 && (!latestScanFilter?.scan_type || !appliedFilters.selectedScanType.includes(latestScanFilter.scan_type))) return false;
    if (appliedFilters.selectedCourier.length > 0 && (!latestScanFilter?.courier || !appliedFilters.selectedCourier.includes(latestScanFilter.courier))) return false;
    if (appliedFilters.selectedFranchise.length > 0 && (!franchisee || !appliedFilters.selectedFranchise.includes(franchisee))) return false;
    if (appliedFilters.selectedProductType.length > 0 && (!latestScanFilter?.product_type || !appliedFilters.selectedProductType.includes(latestScanFilter.product_type))) return false;

    return true;
  });

  const sortedFilteredPackages = [...filteredPackages].sort((a, b) => {
    const getProps = (pkg: PackageRecord) => {
      let latest = pkg.scans?.[pkg.scans.length - 1];
      if (pkg.scans && pkg.scans.length > 0) {
        latest = pkg.scans.reduce((l, c) => new Date(l.updated_at) > new Date(c.updated_at) ? l : c, pkg.scans[0]);
      }
      const scanDate = latest ? new Date(latest.updated_at).getTime() : 0;
      const customerName = getPackageCompanyInfo(pkg).companyName;
      const courierSpeed = `${latest?.courier || ''} ${latest?.delivery_speed || ''}`.toLowerCase();
      // Handle weights that might be empty or strings like "1.5 kg"
      const weightStr = typeof pkg.weight === 'string' ? pkg.weight.replace(/[^0-9.]/g, '') : '';
      const weight = parseFloat(weightStr) || 0;
      
      return { scanDate, customerName, courierSpeed, weight };
    };

    const propsA = getProps(a);
    const propsB = getProps(b);

    if (propsA.scanDate !== propsB.scanDate) {
      return propsB.scanDate - propsA.scanDate; // Scan Date Descending
    }
    if (propsA.customerName !== propsB.customerName) {
      return propsA.customerName.localeCompare(propsB.customerName); // Customer Ascending
    }
    if (propsA.courierSpeed !== propsB.courierSpeed) {
      return propsA.courierSpeed.localeCompare(propsB.courierSpeed); // Courier & Speed Ascending
    }
    return propsA.weight - propsB.weight; // Weight Ascending
  });

  const totalPages = Math.ceil(sortedFilteredPackages.length / itemsPerPage)
  const paginatedPackages = sortedFilteredPackages.slice((currentPage - 1) * itemsPerPage, currentPage * itemsPerPage)

  // Load companies, leads, and operators for all fetched packages
  useEffect(() => {
    if (packages.length === 0) return;

    async function loadVisibleMetadata() {
      const uniqueNsIds = new Set<string>();
      const uniqueOpIds = new Set<string>();

      packages.forEach(pkg => {
        // Extract customer NS ID
        let customerNsId = null;
        if (pkg.scans && pkg.scans.length > 0) {
          const scanWithNsId = pkg.scans.find(s => s.customer_ns_id);
          if (scanWithNsId) customerNsId = scanWithNsId.customer_ns_id;
        }
        if (customerNsId && !companyMap[String(customerNsId)]) {
          uniqueNsIds.add(String(customerNsId));
        }

        // Extract operator ID
        let operatorNsId = pkg.operator_ns_id;
        if (!operatorNsId && pkg.scans && pkg.scans.length > 0) {
          const scanWithOpNsId = pkg.scans.find(s => s.operator_ns_id);
          if (scanWithOpNsId) operatorNsId = scanWithOpNsId.operator_ns_id;
        }
        if (operatorNsId && !operatorMap[operatorNsId]) {
          uniqueOpIds.add(operatorNsId);
        }
      });

      const nsIdArray = Array.from(uniqueNsIds);
      const opIdArray = Array.from(uniqueOpIds);

      if (nsIdArray.length === 0 && opIdArray.length === 0) return;

      try {
        const companyPromises = [];
        const leadPromises = [];
        const operatorPromises = [];

        // Expand nsIdArray to include both string AND numeric types (since Firestore internalid can be string or number)
        const queryTerms: (string | number)[] = [];
        nsIdArray.forEach(id => {
          queryTerms.push(id);
          const num = Number(id);
          if (!isNaN(num) && String(num) === id) {
            queryTerms.push(num);
          }
        });

        // Batch fetch companies and leads in chunks of 30
        for (let i = 0; i < queryTerms.length; i += 30) {
          const chunk = queryTerms.slice(i, i + 30);
          companyPromises.push(getDocs(query(collection(firestore, 'companies'), where('internalid', 'in', chunk))));
          leadPromises.push(getDocs(query(collection(firestore, 'leads'), where('internalid', 'in', chunk))));
        }

        // Batch fetch operators
        for (let i = 0; i < opIdArray.length; i += 30) {
          const chunk = opIdArray.slice(i, i + 30);
          operatorPromises.push(getDocs(query(collection(firestore, 'operators'), where(documentId(), 'in', chunk))));
        }

        const [companySnaps, leadSnaps, operatorSnaps] = await Promise.all([
          Promise.all(companyPromises),
          Promise.all(leadPromises),
          Promise.all(operatorPromises)
        ]);

        const newCMap: Record<string, { id: string, name: string, franchisee?: string }> = {};
        const processDocs = (snap: any) => {
          snap.docs.forEach((doc: any) => {
            const data = doc.data();
            const keys = [
              data.internalid !== undefined && data.internalid !== null ? String(data.internalid) : null,
              data.internalId !== undefined && data.internalId !== null ? String(data.internalId) : null,
              doc.id
            ].filter(Boolean) as string[];

            keys.forEach(key => {
              newCMap[key] = {
                id: doc.id,
                name: data.companyName || data.company_name || data.name || 'Unknown Company',
                franchisee: data.franchisee || data.franchiseeName || ''
              };
            });
          });
        };

        companySnaps.forEach(processDocs);
        leadSnaps.forEach(processDocs);

        const newOMap: Record<string, Operator> = {};
        operatorSnaps.forEach(snap => {
          snap.docs.forEach((doc: any) => {
            const data = doc.data() as Operator;
            if (doc.id) {
              newOMap[doc.id] = { ...data, internalId: doc.id };
            }
          });
        });

        if (Object.keys(newCMap).length > 0) {
          setCompanyMap(prev => ({ ...prev, ...newCMap }));
        }
        if (Object.keys(newOMap).length > 0) {
          setOperatorMap(prev => ({ ...prev, ...newOMap }));
        }
      } catch (error) {
        console.error("Error lazy loading metadata:", error);
      }
    }

    loadVisibleMetadata();
  }, [packages]);

  const kpiCounts = useMemo(() => {
    let missingStatus = 0;
    let notDelivered = 0;
    let delivered = 0;

    for (const p of scopedPackages) {
      const missing = isMissingRealTimeStatus(p);
      if (missing) {
        missingStatus++;
        continue;
      }
      const statusLower = p.real_time_status?.status?.toLowerCase() || '';
      if (p.real_time_status?.delivered || statusLower.includes('delivered')) {
        delivered++;
      } else {
        const hasExcluded = p.scans?.some(scan => {
          const type = scan.scan_type?.toLowerCase() || '';
          return type.includes('futile') || type.includes('stockzee') || type.includes('allocate');
        }) || false;
        if (!hasExcluded) {
          notDelivered++;
        }
      }
    }

    return {
      total: scopedPackages.length,
      missingStatus,
      notDelivered,
      delivered,
    };
  }, [scopedPackages]);

  if (loading) {
    return <FullScreenLoader message="Loading Scan Events..." />;
  }

  return (
    <div className="space-y-6">
      <PageHeader
        title="Scan Events"
        description="Track package scanning events, live courier status, and linked customers."
        actions={
          <>
            {selectedBarcodes.size > 0 && (
              <Button
                onClick={handleBulkCheckStatus}
                className="flex items-center gap-2 bg-[#095c7b] hover:bg-[#07475f] text-white shadow-xs"
                disabled={Object.values(statusLoading).some(Boolean)}
              >
                <RefreshCw className={`h-4 w-4 ${Object.values(statusLoading).some(Boolean) ? 'animate-spin' : ''}`} />
                Sync Selected ({selectedBarcodes.size})
              </Button>
            )}
            <Button
              variant="outline"
              onClick={exportToCSV}
              disabled={filteredPackages.length === 0}
              className="flex items-center gap-2 bg-white border-[#1A3D33]/15 text-[#1A3D33] hover:bg-slate-50 shadow-xs"
            >
              <Download className="h-4 w-4 text-[#095c7b]" />
              Export CSV
            </Button>
          </>
        }
      />

      <div id="step-scan-kpis" className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <Card
          className={`bg-white border-slate-200/90 shadow-xs transition-all duration-150 ${
            !appliedFilters.filterMissingStatus && !appliedFilters.filterNotDelivered
              ? 'ring-1 ring-[#095c7b]/25 border-[#095c7b]/40'
              : 'cursor-pointer hover:border-[#095c7b]/40 hover:shadow-sm'
          }`}
          onClick={() => {
            if (appliedFilters.filterMissingStatus || appliedFilters.filterNotDelivered) {
              applyFilters((prev) => ({ ...prev, filterMissingStatus: false, filterNotDelivered: false }));
            }
          }}
        >
          <CardHeader className="pb-2 flex flex-row items-center justify-between space-y-0">
            <CardTitle className="text-xs font-semibold uppercase tracking-wider text-slate-500 flex items-center gap-2">
              <Package className="h-4 w-4 text-[#095c7b]" />
              Total Packages
            </CardTitle>
            {(appliedFilters.filterMissingStatus || appliedFilters.filterNotDelivered) && (
              <span className="text-[11px] font-medium text-[#095c7b] hover:underline">Show all</span>
            )}
          </CardHeader>
          <CardContent>
            <div className="text-2xl font-bold tracking-tight text-slate-900 tabular-nums">
              <AnimatedMetric value={kpiCounts.total} />
            </div>
            <p className="text-xs text-slate-500 mt-1 tabular-nums">
              {filteredPackages.length === kpiCounts.total
                ? 'All loaded packages'
                : `${filteredPackages.length.toLocaleString()} matching current filters`}
            </p>
          </CardContent>
        </Card>

        <Card
          role="button"
          tabIndex={0}
          onKeyDown={(e) => {
            if (e.key === 'Enter' || e.key === ' ') {
              e.preventDefault();
              applyFilters((prev) => ({ ...prev, filterMissingStatus: !prev.filterMissingStatus }));
            }
          }}
          className={`bg-white cursor-pointer transition-all duration-150 shadow-xs focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#095c7b] ${
            appliedFilters.filterMissingStatus
              ? 'border-[#095c7b] ring-2 ring-[#095c7b]/20 bg-[#095c7b]/[0.02]'
              : 'border-slate-200/90 hover:border-[#095c7b]/40 hover:shadow-sm'
          }`}
          onClick={() => applyFilters((prev) => ({ ...prev, filterMissingStatus: !prev.filterMissingStatus }))}
        >
          <CardHeader className="pb-2 flex flex-row items-center justify-between space-y-0">
            <CardTitle className="text-xs font-semibold uppercase tracking-wider text-slate-500 flex items-center gap-2">
              <RefreshCw className="h-4 w-4 text-amber-500" />
              Missing Real-time Status
            </CardTitle>
            {appliedFilters.filterMissingStatus && (
              <Badge variant="secondary" className="bg-[#095c7b]/10 text-[#095c7b] border-0 text-[10px] font-semibold">
                Filtered
              </Badge>
            )}
          </CardHeader>
          <CardContent>
            <div className="text-2xl font-bold tracking-tight text-slate-900 tabular-nums">
              <AnimatedMetric value={kpiCounts.missingStatus} />
            </div>
            <p className="text-xs text-slate-500 mt-1">
              Click to {appliedFilters.filterMissingStatus ? 'clear filter' : 'filter'}
            </p>
          </CardContent>
        </Card>

        <Card
          role="button"
          tabIndex={0}
          onKeyDown={(e) => {
            if (e.key === 'Enter' || e.key === ' ') {
              e.preventDefault();
              applyFilters((prev) => ({ ...prev, filterNotDelivered: !prev.filterNotDelivered }));
            }
          }}
          className={`bg-white cursor-pointer transition-all duration-150 shadow-xs focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#095c7b] ${
            appliedFilters.filterNotDelivered
              ? 'border-[#095c7b] ring-2 ring-[#095c7b]/20 bg-[#095c7b]/[0.02]'
              : 'border-slate-200/90 hover:border-[#095c7b]/40 hover:shadow-sm'
          }`}
          onClick={() => applyFilters((prev) => ({ ...prev, filterNotDelivered: !prev.filterNotDelivered }))}
        >
          <CardHeader className="pb-2 flex flex-row items-center justify-between space-y-0">
            <CardTitle className="text-xs font-semibold uppercase tracking-wider text-slate-500 flex items-center gap-2">
              <Clock className="h-4 w-4 text-rose-500" />
              Status: Not Delivered
            </CardTitle>
            {appliedFilters.filterNotDelivered && (
              <Badge variant="secondary" className="bg-[#095c7b]/10 text-[#095c7b] border-0 text-[10px] font-semibold">
                Filtered
              </Badge>
            )}
          </CardHeader>
          <CardContent>
            <div className="text-2xl font-bold tracking-tight text-slate-900 tabular-nums">
              <AnimatedMetric value={kpiCounts.notDelivered} />
            </div>
            <p className="text-xs text-slate-500 mt-1">
              Click to {appliedFilters.filterNotDelivered ? 'clear filter' : 'filter'}
            </p>
          </CardContent>
        </Card>

        <Card className="bg-white border-slate-200/90 shadow-xs">
          <CardHeader className="pb-2">
            <CardTitle className="text-xs font-semibold uppercase tracking-wider text-slate-500 flex items-center gap-2">
              <CheckCircle2 className="h-4 w-4 text-emerald-600" />
              Delivered
            </CardTitle>
          </CardHeader>
          <CardContent>
            <div className="text-2xl font-bold tracking-tight text-slate-900 tabular-nums">
              <AnimatedMetric value={kpiCounts.delivered} />
            </div>
            <p className="text-xs text-slate-500 mt-1 tabular-nums">
              {kpiCounts.total > 0
                ? `${Math.round((kpiCounts.delivered / kpiCounts.total) * 100)}% of loaded packages`
                : 'No packages loaded'}
            </p>
          </CardContent>
        </Card>
      </div>

      <Card className="bg-white border-slate-200/90 shadow-sm">
        <CardHeader className="pb-4 border-b border-slate-100">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
            <div>
              <CardTitle className="text-lg font-semibold text-slate-900 flex items-center gap-2">
                <Package className="h-5 w-5 text-[#095c7b]" />
                Packages Directory
              </CardTitle>
              <CardDescription className="mt-1">
                All scanned packages synced from MailPlus API. Showing{' '}
                <span className="font-medium text-slate-700 tabular-nums">{filteredPackages.length.toLocaleString()}</span>{' '}
                package{filteredPackages.length === 1 ? '' : 's'}.
              </CardDescription>
            </div>
          </div>
        </CardHeader>
        <CardContent className="pt-5">
          <div className="rounded-xl border border-slate-200/80 bg-slate-50/70 p-4 mb-5">
            <div id="step-scan-filters" className="grid grid-cols-1 md:grid-cols-3 lg:grid-cols-4 gap-3.5">
              <div>
                <label className="text-xs font-medium text-slate-700 mb-1.5 block">Search Barcode</label>
                <Input
                  placeholder="E.g. MP123456"
                  value={draftFilters.filterBarcode}
                  onChange={e => updateDraftFilter('filterBarcode', e.target.value)}
                  onKeyDown={e => onFilterKeyDown(e, () => applyFilters())}
                  className="bg-white"
                />
              </div>
              <div>
                <label className="text-xs font-medium text-slate-700 mb-1.5 block">Connote Number</label>
                <Input
                  placeholder="E.g. CON-123"
                  value={draftFilters.filterConnoteNumber}
                  onChange={e => updateDraftFilter('filterConnoteNumber', e.target.value)}
                  onKeyDown={e => onFilterKeyDown(e, () => applyFilters())}
                  className="bg-white"
                />
              </div>
              <div>
                <div className="flex justify-between items-center mb-1.5">
                  <label className="text-xs font-medium text-slate-700 block">Signed Customer</label>
                  {!isFranchisee && (
                    <div className="flex items-center gap-1.5">
                      <Switch
                        id="unlinked-filter-events"
                        checked={draftFilters.filterUnlinked}
                        onCheckedChange={(val) => updateDraftFilter('filterUnlinked', val)}
                        className="scale-75 data-[state=checked]:bg-[#095c7b]"
                      />
                      <label htmlFor="unlinked-filter-events" className="text-[11px] font-medium text-slate-600 cursor-pointer">
                        Unlinked Only
                      </label>
                    </div>
                  )}
                </div>
                <Input
                  placeholder="E.g. Acme Corp"
                  value={draftFilters.filterCustomer}
                  onChange={e => updateDraftFilter('filterCustomer', e.target.value)}
                  onKeyDown={e => onFilterKeyDown(e, () => applyFilters())}
                  disabled={!isFranchisee && draftFilters.filterUnlinked}
                  className={!isFranchisee && draftFilters.filterUnlinked ? "opacity-50 bg-slate-100" : "bg-white"}
                />
              </div>
              {!isFranchisee && (
                <div>
                  <label className="text-xs font-medium text-slate-700 mb-1.5 block">Franchise</label>
                  <MultiSelectCombobox
                    options={uniqueFranchisees}
                    selected={draftFilters.selectedFranchise}
                    onSelectedChange={(val) => updateDraftFilter('selectedFranchise', val)}
                    placeholder="Select Franchise..."
                  />
                </div>
              )}
              <div>
                <label className="text-xs font-medium text-slate-700 mb-1.5 block">Scan / Sync Date</label>
                <SearchableSelect
                  value={draftFilters.filterDateRange}
                  onValueChange={(val) => {
                    updateDraftFilter('filterDateRange', val);
                    if (val !== 'custom') {
                      updateDraftFilter('filterDate', '');
                    }
                  }}
                  options={[
                    { value: 'all', label: 'All Time' },
                    { value: 'today', label: 'Today' },
                    { value: 'yesterday', label: 'Yesterday' },
                    { value: 'this_week', label: 'This Week' },
                    { value: 'last_week', label: 'Last Week' },
                    { value: 'this_month', label: 'This Month' },
                    { value: 'last_month', label: 'Last Month' },
                    { value: 'custom', label: 'Custom Date' },
                  ]}
                  placeholder="All Time"
                  searchPlaceholder="Search date range..."
                  triggerClassName="bg-white"
                />
              </div>
              {draftFilters.filterDateRange === 'custom' && (
                <div>
                  <label className="text-xs font-medium text-slate-700 mb-1.5 block">Custom Date</label>
                  <Input
                    type="date"
                    value={draftFilters.filterDate}
                    onChange={e => updateDraftFilter('filterDate', e.target.value)}
                    className="bg-white"
                  />
                </div>
              )}
              <div>
                <label className="text-xs font-medium text-slate-700 mb-1.5 block">Max Records</label>
                <SearchableSelect
                  value={String(draftFilters.fetchLimit)}
                  onValueChange={(val) => updateDraftFilter('fetchLimit', Number(val))}
                  options={[
                    { value: '1000', label: '1,000 Records' },
                    { value: '2500', label: '2,500 Records' },
                    { value: '5000', label: '5,000 Records' },
                    { value: '10000', label: '10,000 Records' },
                  ]}
                  placeholder="5,000 Records"
                  searchPlaceholder="Search limit..."
                  triggerClassName="bg-white"
                />
              </div>
              <div>
                <label className="text-xs font-medium text-slate-700 mb-1.5 block">Recipient (Suburb, State, Postcode)</label>
                <Input
                  placeholder="E.g. Sydney"
                  value={draftFilters.filterRecipient}
                  onChange={e => updateDraftFilter('filterRecipient', e.target.value)}
                  onKeyDown={e => onFilterKeyDown(e, () => applyFilters())}
                  className="bg-white"
                />
              </div>
              <div>
                <label className="text-xs font-medium text-slate-700 mb-1.5 block">Product Type</label>
                <MultiSelectCombobox
                  options={uniqueProductTypes}
                  selected={draftFilters.selectedProductType}
                  onSelectedChange={(val) => updateDraftFilter('selectedProductType', val)}
                  placeholder="Select Product..."
                />
              </div>
              <div>
                <label className="text-xs font-medium text-slate-700 mb-1.5 block">Speed</label>
                <MultiSelectCombobox
                  options={uniqueSpeeds}
                  selected={draftFilters.selectedSpeed}
                  onSelectedChange={(val) => updateDraftFilter('selectedSpeed', val)}
                  placeholder="Select Speed..."
                />
              </div>
              <div>
                <label className="text-xs font-medium text-slate-700 mb-1.5 block">Scan Type</label>
                <MultiSelectCombobox
                  options={uniqueScanTypes}
                  selected={draftFilters.selectedScanType}
                  onSelectedChange={(val) => updateDraftFilter('selectedScanType', val)}
                  placeholder="Select Type..."
                />
              </div>
              <div>
                <label className="text-xs font-medium text-slate-700 mb-1.5 block">Courier</label>
                <MultiSelectCombobox
                  options={uniqueCouriers}
                  selected={draftFilters.selectedCourier}
                  onSelectedChange={(val) => updateDraftFilter('selectedCourier', val)}
                  placeholder="Select Courier..."
                />
              </div>
            </div>
            <div className="flex flex-wrap items-center justify-between gap-3 mt-4 pt-3.5 border-t border-slate-200/70">
              <div className="text-xs text-slate-500">
                {selectedBarcodes.size > 0 ? (
                  <span className="font-medium text-[#095c7b] tabular-nums">
                    {selectedBarcodes.size} package{selectedBarcodes.size === 1 ? '' : 's'} selected for sync
                  </span>
                ) : (
                  <span>Press Enter in any text field or click Apply to update results</span>
                )}
              </div>
              <ApplyFiltersButton
                onApply={() => applyFilters()}
                onReset={() => resetFilters()}
                hasUnappliedFilters={hasUnappliedFilters}
                hasActiveFilters={hasActiveFilters}
                isLoading={loading}
                showPendingHint
              />
            </div>
          </div>

          <div id="step-scan-table" className="rounded-xl border border-slate-200 bg-white overflow-x-auto">
            <Table>
              <TableHeader className="bg-slate-50/90 border-b border-slate-200">
                <TableRow className="hover:bg-slate-50/90">
                  <TableHead className="w-[40px] pl-4">
                    <Checkbox
                      aria-label="Select all filtered packages"
                      checked={sortedFilteredPackages.length > 0 && sortedFilteredPackages.every(p => selectedBarcodes.has(p.code))}
                      onCheckedChange={(checked) => {
                        const newSelected = new Set(selectedBarcodes);
                        if (checked) {
                          sortedFilteredPackages.forEach(p => newSelected.add(p.code));
                        } else {
                          sortedFilteredPackages.forEach(p => newSelected.delete(p.code));
                        }
                        setSelectedBarcodes(newSelected);
                      }}
                    />
                  </TableHead>
                  <TableHead className="w-[36px]"></TableHead>
                  <TableHead className="text-xs font-semibold uppercase tracking-wider text-slate-500 whitespace-nowrap">Scan Date</TableHead>
                  <TableHead className="text-xs font-semibold uppercase tracking-wider text-slate-500 whitespace-nowrap">Barcode</TableHead>
                  <TableHead className="text-xs font-semibold uppercase tracking-wider text-slate-500 whitespace-nowrap">Connote</TableHead>
                  <TableHead className="text-xs font-semibold uppercase tracking-wider text-slate-500 whitespace-nowrap">Courier &amp; Speed</TableHead>
                  <TableHead className="text-xs font-semibold uppercase tracking-wider text-slate-500 whitespace-nowrap">Product</TableHead>
                  <TableHead className="text-xs font-semibold uppercase tracking-wider text-slate-500 whitespace-nowrap">MailPlus Scan</TableHead>
                  <TableHead className="text-xs font-semibold uppercase tracking-wider text-slate-500 whitespace-nowrap">Real-time Status</TableHead>
                  <TableHead className="text-xs font-semibold uppercase tracking-wider text-slate-500 whitespace-nowrap">Signed Customer</TableHead>
                  <TableHead className="text-xs font-semibold uppercase tracking-wider text-slate-500 whitespace-nowrap">Franchisee</TableHead>
                  <TableHead className="text-xs font-semibold uppercase tracking-wider text-slate-500 whitespace-nowrap pr-4">Operator</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {filteredPackages.length === 0 ? (
                  <TableRow className="hover:bg-transparent">
                    <TableCell colSpan={12} className="py-14 text-center">
                      <div className="flex flex-col items-center justify-center max-w-sm mx-auto space-y-2.5">
                        <div className="h-11 w-11 rounded-full bg-slate-100 flex items-center justify-center text-slate-400">
                          <Package className="h-5 w-5" />
                        </div>
                        <p className="text-sm font-semibold text-slate-800">No scan events match your view</p>
                        <p className="text-xs text-slate-500 leading-relaxed">
                          {hasActiveFilters
                            ? 'Try broadening your date range, clearing a filter, or checking the barcode spelling.'
                            : 'No packages are available in this range yet. They will appear once the daily sync runs.'}
                        </p>
                        {hasActiveFilters && (
                          <Button
                            variant="outline"
                            size="sm"
                            onClick={() => resetFilters()}
                            className="mt-1 h-8 gap-1.5 text-xs border-slate-200 text-slate-700 hover:bg-slate-50"
                          >
                            <RotateCcw className="h-3.5 w-3.5" />
                            Reset Filters
                          </Button>
                        )}
                      </div>
                    </TableCell>
                  </TableRow>
                ) : (
                  paginatedPackages.map((pkg) => {
                    const isExpanded = expandedRows.has(pkg.code)

                    // Determine Customer using the first available customer_ns_id from scans
                    let customerNsId = null;
                    if (pkg.scans && pkg.scans.length > 0) {
                      const scanWithNsId = pkg.scans.find(s => s.customer_ns_id)
                      if (scanWithNsId) customerNsId = scanWithNsId.customer_ns_id
                    }

                    const company = customerNsId ? companyMap[customerNsId] : null

                    // Determine the latest scan
                    let latestScan = pkg.scans?.[pkg.scans.length - 1]
                    if (pkg.scans && pkg.scans.length > 0) {
                      latestScan = pkg.scans.reduce((latest, current) => {
                        return new Date(latest.updated_at) > new Date(current.updated_at) ? latest : current;
                      }, pkg.scans[0]);
                    }

                    const connoteValue =
                      pkg.connote_number ||
                      (pkg.scans && pkg.scans.length > 0 ? pkg.scans[pkg.scans.length - 1].connote_number : null) ||
                      null;

                    return (
                      <React.Fragment key={pkg.code}>
                        <TableRow
                          className={`group transition-colors cursor-pointer ${
                            isExpanded ? 'bg-slate-50/90 hover:bg-slate-50' : 'hover:bg-slate-50/70'
                          }`}
                          onClick={() => toggleRow(pkg.code)}
                        >
                          <TableCell className="pl-4" onClick={(e) => e.stopPropagation()}>
                            <Checkbox
                              aria-label={`Select package ${pkg.code}`}
                              checked={selectedBarcodes.has(pkg.code)}
                              onCheckedChange={(checked) => {
                                const newSelected = new Set(selectedBarcodes);
                                if (checked) {
                                  newSelected.add(pkg.code);
                                } else {
                                  newSelected.delete(pkg.code);
                                }
                                setSelectedBarcodes(newSelected);
                              }}
                            />
                          </TableCell>
                          <TableCell className="pl-2 pr-1">
                            {isExpanded ? (
                              <ChevronDown className="h-4 w-4 text-[#095c7b]" />
                            ) : (
                              <ChevronRight className="h-4 w-4 text-slate-400 group-hover:text-slate-600 transition-colors" />
                            )}
                          </TableCell>
                          <TableCell className="text-slate-600 text-xs tabular-nums whitespace-nowrap">
                            {latestScan ? new Date(latestScan.updated_at).toLocaleString() : '-'}
                          </TableCell>
                          <TableCell className="font-medium text-slate-900 whitespace-nowrap">
                            <div className="flex items-center gap-1.5">
                              <span className="font-mono text-xs tabular-nums">{pkg.code}</span>
                              <button
                                type="button"
                                onClick={(e) => {
                                  e.stopPropagation();
                                  navigator.clipboard.writeText(pkg.code);
                                  toast.success('Barcode copied');
                                }}
                                className="p-1 rounded text-slate-400 hover:text-[#095c7b] hover:bg-[#095c7b]/10 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#095c7b] transition-colors"
                                title="Copy Barcode"
                                aria-label={`Copy barcode ${pkg.code}`}
                              >
                                <Copy className="h-3 w-3" />
                              </button>
                            </div>
                          </TableCell>
                          <TableCell className="whitespace-nowrap">
                            <div className="flex items-center gap-1.5">
                              <span className="font-mono text-xs text-slate-700 tabular-nums">{connoteValue || '-'}</span>
                              {connoteValue && (
                                <button
                                  type="button"
                                  onClick={(e) => {
                                    e.stopPropagation();
                                    navigator.clipboard.writeText(connoteValue);
                                    toast.success('Connote Number copied');
                                  }}
                                  className="p-1 rounded text-slate-400 hover:text-[#095c7b] hover:bg-[#095c7b]/10 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#095c7b] transition-colors"
                                  title="Copy Connote Number"
                                  aria-label={`Copy connote number ${connoteValue}`}
                                >
                                  <Copy className="h-3 w-3" />
                                </button>
                              )}
                            </div>
                          </TableCell>
                          <TableCell className="text-sm whitespace-nowrap">
                            <div className="flex flex-col">
                              <span className="font-medium text-slate-800 capitalize text-xs">
                                {latestScan?.courier?.replace('_', ' ') || '-'}
                              </span>
                              <span className="text-[11px] text-slate-500">{latestScan?.delivery_speed || '-'}</span>
                            </div>
                          </TableCell>
                          <TableCell className="text-xs text-slate-700 capitalize whitespace-nowrap">
                            {latestScan?.product_type || '-'}
                          </TableCell>
                          <TableCell className="whitespace-nowrap">
                            {latestScan ? (
                              <Badge variant="outline" className={`${getBadgeColor(latestScan.scan_type)} text-[11px] font-medium`}>
                                {latestScan.scan_type}
                              </Badge>
                            ) : (
                              <span className="text-slate-400 text-xs">No Scans</span>
                            )}
                          </TableCell>
                          <TableCell>
                            <div className="flex items-center gap-2">
                              {!isMissingRealTimeStatus(pkg) && pkg.real_time_status ? (
                                <div className="flex flex-col min-w-0">
                                  <span
                                    className={`text-xs font-medium truncate max-w-[170px] ${
                                      pkg.real_time_status.delivered || pkg.real_time_status.status.toLowerCase().includes('delivered')
                                        ? 'text-emerald-700'
                                        : 'text-slate-800'
                                    }`}
                                    title={pkg.real_time_status.status}
                                  >
                                    {pkg.real_time_status.status}
                                  </span>
                                  {pkg.real_time_status.last_location && (
                                    <span className="text-[11px] text-slate-500 truncate max-w-[170px]" title={pkg.real_time_status.last_location}>
                                      Loc: {pkg.real_time_status.last_location}
                                    </span>
                                  )}
                                  {pkg.real_time_status.estimated_delivery_date && (
                                    <span className="text-[11px] text-[#095c7b] font-medium truncate max-w-[170px] tabular-nums">
                                      ETA: {new Date(pkg.real_time_status.estimated_delivery_date).toLocaleDateString()}
                                    </span>
                                  )}
                                  <span className="text-[10px] text-slate-400 tabular-nums">
                                    {new Date(pkg.real_time_status.updated_at).toLocaleString()}
                                  </span>
                                </div>
                              ) : (
                                <div className="flex flex-col">
                                  <span
                                    className="text-xs text-amber-700 font-medium truncate max-w-[170px]"
                                    title={pkg.real_time_status?.status || 'Not checked'}
                                  >
                                    {pkg.real_time_status?.status ? 'Shipping info approved' : 'Not checked'}
                                  </span>
                                  {pkg.real_time_status?.updated_at && (
                                    <span className="text-[10px] text-slate-400 tabular-nums">
                                      {new Date(pkg.real_time_status.updated_at).toLocaleString()}
                                    </span>
                                  )}
                                </div>
                              )}
                              {!latestScan?.scan_type?.toLowerCase().includes('futile') && (
                                <button
                                  type="button"
                                  onClick={(e) => { e.stopPropagation(); handleCheckStatus(pkg); }}
                                  disabled={statusLoading[pkg.code]}
                                  className="p-1.5 rounded-md hover:bg-[#095c7b]/10 text-slate-400 hover:text-[#095c7b] disabled:opacity-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#095c7b] transition-colors shrink-0"
                                  title="Check latest status"
                                  aria-label={`Refresh status for ${pkg.code}`}
                                >
                                  <RefreshCw className={`h-3.5 w-3.5 ${statusLoading[pkg.code] ? 'animate-spin text-[#095c7b]' : ''}`} />
                                </button>
                              )}
                            </div>
                          </TableCell>
                          <TableCell onClick={(e) => e.stopPropagation()}>
                            {company ? (
                              <Link
                                href={`/companies/${company.id}`}
                                className="text-[#095c7b] hover:text-[#07475f] hover:underline inline-flex items-center gap-1 text-xs font-medium max-w-[180px]"
                                target="_blank"
                              >
                                <span className="truncate">{company.name}</span>
                                <ExternalLink className="h-3 w-3 shrink-0" />
                              </Link>
                            ) : (
                              <span className="text-slate-400 text-xs">
                                {customerNsId ? `Unknown (NS ID: ${customerNsId})` : 'Unlinked'}
                              </span>
                            )}
                          </TableCell>
                          <TableCell className="text-xs text-slate-700 whitespace-nowrap">
                            {company?.franchisee || '-'}
                          </TableCell>
                          <TableCell className="text-xs text-slate-700 pr-4 whitespace-nowrap">
                            {(() => {
                              let operatorNsId = pkg.operator_ns_id;
                              if (!operatorNsId && pkg.scans && pkg.scans.length > 0) {
                                const scanWithOpNsId = pkg.scans.find(s => s.operator_ns_id);
                                if (scanWithOpNsId) operatorNsId = scanWithOpNsId.operator_ns_id;
                              }
                              if (operatorNsId && operatorMap[operatorNsId]) {
                                const op = operatorMap[operatorNsId];
                                return (
                                  <div className="flex flex-col">
                                    <span className="font-medium text-slate-800">{`${op.givenNames} ${op.surname}`.trim()}</span>
                                    {op.contactPhone && (
                                      <span className="text-[11px] text-slate-400 tabular-nums">{op.contactPhone}</span>
                                    )}
                                  </div>
                                );
                              }
                              return <span className="text-slate-400">-</span>;
                            })()}
                          </TableCell>
                        </TableRow>

                        {/* Expanded Scans Sub-table */}
                        {isExpanded && (
                          <TableRow className="bg-slate-50/70 hover:bg-slate-50/70">
                            <TableCell colSpan={12} className="p-0 border-b border-slate-200">
                              <div className="px-6 sm:px-12 py-5 space-y-4">
                                <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
                                  <div className="bg-white p-3.5 rounded-lg border border-slate-200/90">
                                    <h5 className="text-[11px] font-semibold text-slate-500 uppercase tracking-wider mb-2">Package Details</h5>
                                    <div className="space-y-1.5 text-xs text-slate-700">
                                      <p className="tabular-nums"><span className="font-medium text-slate-900">Manifested At:</span> {pkg.manifested_at ? new Date(pkg.manifested_at).toLocaleString() : '-'}</p>
                                      <p className="tabular-nums"><span className="font-medium text-slate-900">Weight:</span> {pkg.weight || '-'}</p>
                                    </div>
                                  </div>
                                  <div className="bg-white p-3.5 rounded-lg border border-slate-200/90">
                                    <h5 className="text-[11px] font-semibold text-slate-500 uppercase tracking-wider mb-2">Delivery Details</h5>
                                    <div className="space-y-1.5 text-xs text-slate-700">
                                      <p><span className="font-medium text-slate-900">Speed:</span> {latestScan?.delivery_speed || '-'}</p>
                                      <p><span className="font-medium text-slate-900">Zone:</span> {latestScan?.delivery_zone || '-'}</p>
                                      <p className="tabular-nums"><span className="font-medium text-slate-900">Depot ID:</span> {latestScan?.depot_id || '-'}</p>
                                      {latestScan?.depot_id && partnerLocationMap[latestScan.depot_id] && (
                                        <p><span className="font-medium text-slate-900">Partner Location:</span> {partnerLocationMap[latestScan.depot_id].name}</p>
                                      )}
                                    </div>
                                  </div>
                                  <div className="bg-white p-3.5 rounded-lg border border-slate-200/90">
                                    <h5 className="text-[11px] font-semibold text-slate-500 uppercase tracking-wider mb-2">Recipient Details</h5>
                                    <div className="space-y-1 text-xs text-slate-700">
                                      <p className="font-semibold text-slate-900">{latestScan?.receiver_name || '-'}</p>
                                      <p>{latestScan?.email || '-'}</p>
                                      <p className="tabular-nums">{latestScan?.phone || '-'}</p>
                                      <p className="text-slate-500 pt-0.5">
                                        {[latestScan?.address1, latestScan?.address2, latestScan?.receiver_suburb, latestScan?.state, latestScan?.post_code].filter(Boolean).join(', ') || '-'}
                                      </p>
                                    </div>
                                  </div>
                                </div>

                                <div className="flex items-center justify-between pt-1">
                                  <h4 className="text-xs font-semibold uppercase tracking-wider text-slate-600 flex items-center gap-2">
                                    <Truck className="h-4 w-4 text-[#095c7b]" />
                                    Scan History ({pkg.scans?.length || 0})
                                  </h4>
                                  <Link href={`/admin/tickets/create?identifier=${pkg.code}`} onClick={e => e.stopPropagation()}>
                                    <Button
                                      variant="outline"
                                      size="sm"
                                      className="flex items-center gap-1.5 h-8 text-xs font-medium text-[#095c7b] border-[#095c7b]/30 bg-white hover:bg-[#095c7b]/5"
                                    >
                                      <PlusCircle className="h-3.5 w-3.5" />
                                      Create Ticket
                                    </Button>
                                  </Link>
                                </div>

                                {pkg.scans && pkg.scans.length > 0 ? (
                                  <div className="rounded-lg border border-slate-200 bg-white overflow-hidden">
                                    <Table>
                                      <TableHeader className="bg-slate-50">
                                        <TableRow className="hover:bg-slate-50">
                                          <TableHead className="h-8 text-[11px] font-semibold uppercase tracking-wider text-slate-500">Date</TableHead>
                                          <TableHead className="h-8 text-[11px] font-semibold uppercase tracking-wider text-slate-500">Type</TableHead>
                                          <TableHead className="h-8 text-[11px] font-semibold uppercase tracking-wider text-slate-500">Courier</TableHead>
                                          <TableHead className="h-8 text-[11px] font-semibold uppercase tracking-wider text-slate-500">Receiver</TableHead>
                                          <TableHead className="h-8 text-[11px] font-semibold uppercase tracking-wider text-slate-500">Details</TableHead>
                                        </TableRow>
                                      </TableHeader>
                                      <TableBody>
                                        {pkg.scans.map((scan) => (
                                          <TableRow key={scan.id} className="hover:bg-slate-50/50">
                                            <TableCell className="text-xs text-slate-600 tabular-nums whitespace-nowrap">
                                              {new Date(scan.updated_at).toLocaleString()}
                                            </TableCell>
                                            <TableCell className="text-xs font-medium whitespace-nowrap">
                                              <Badge variant="outline" className={getBadgeColor(scan.scan_type) + " text-[10px] px-1.5 py-0 h-5"}>
                                                {scan.scan_type}
                                              </Badge>
                                            </TableCell>
                                            <TableCell className="text-xs capitalize text-slate-700 whitespace-nowrap">
                                              {scan.courier?.replace('_', ' ')}
                                            </TableCell>
                                            <TableCell className="text-xs text-slate-700">
                                              {scan.receiver_name} {scan.receiver_suburb ? `(${scan.receiver_suburb})` : ''}
                                            </TableCell>
                                            <TableCell className="text-xs text-slate-500 max-w-xs truncate" title={scan.futile_reason}>
                                              {scan.futile_reason || '-'}
                                            </TableCell>
                                          </TableRow>
                                        ))}
                                      </TableBody>
                                    </Table>
                                  </div>
                                ) : (
                                  <p className="text-xs text-slate-500">No scan events recorded for this package.</p>
                                )}
                              </div>
                            </TableCell>
                          </TableRow>
                        )}
                      </React.Fragment>
                    )
                  })
                )}
              </TableBody>
            </Table>
          </div>

          {totalPages > 1 && (
            <div className="flex flex-col sm:flex-row items-center justify-between mt-4 pt-3 border-t border-slate-100 gap-4">
              <div className="text-xs text-slate-500 tabular-nums">
                Showing <span className="font-medium text-slate-700">{(currentPage - 1) * itemsPerPage + 1}</span> to{' '}
                <span className="font-medium text-slate-700">{Math.min(currentPage * itemsPerPage, filteredPackages.length)}</span> of{' '}
                <span className="font-medium text-slate-700">{filteredPackages.length.toLocaleString()}</span> packages
              </div>
              <div className="flex items-center gap-2">
                <Button
                  variant="outline"
                  size="sm"
                  onClick={() => setCurrentPage(prev => Math.max(1, prev - 1))}
                  disabled={currentPage === 1}
                  className="h-8 text-xs bg-white"
                >
                  Previous
                </Button>
                <span className="text-xs font-medium text-slate-600 px-2 tabular-nums">
                  Page {currentPage} of {totalPages}
                </span>
                <Button
                  variant="outline"
                  size="sm"
                  onClick={() => setCurrentPage(prev => Math.min(totalPages, prev + 1))}
                  disabled={currentPage === totalPages}
                  className="h-8 text-xs bg-white"
                >
                  Next
                </Button>
              </div>
            </div>
          )}
        </CardContent>
      </Card>
      <ExportRequestDialog {...exportAccess.dialogProps} />
    </div>
  )
}
