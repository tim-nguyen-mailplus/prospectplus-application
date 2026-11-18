'use client';

import React, { useState, useEffect, useMemo, useRef } from 'react';
import { doc, getDoc, getDocs, collection, query, where, updateDoc, setDoc } from 'firebase/firestore';
import { firestore } from '@/lib/firebase';
import { Franchisee, Operator } from '@/lib/types';
import { parseAndEnrichLodgementPoints, LodgementPoint } from '@/lib/lodgement-helpers';
import { getAllFranchisees, getOperatorsForFranchisee, getLpoParentsForFranchisee, getAllLpoParents } from '@/services/firebase';
import { Autocomplete } from '@react-google-maps/api';
import { useGoogleMapsScript } from '@/hooks/use-google-maps';
import { Loader } from '@/components/ui/loader';
import { useToast } from '@/hooks/use-toast';
import { Button } from '@/components/ui/button';
import { Select, SelectContent, SelectGroup, SelectItem, SelectLabel, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { Input } from '@/components/ui/input';
import { Checkbox } from '@/components/ui/checkbox';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { MapPin, Plus, Trash2, ShieldAlert, Check, Copy, Info, ChevronDown, ArrowUpDown, ArrowUp, ArrowDown } from 'lucide-react';
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover';
import { Badge } from '@/components/ui/badge';

type SuburbSortField = 'suburbs' | 'post_code' | 'state' | 'operators' | 'parent_lpo_id' | 'next_day';
type DepotSortField = 'name' | 'location' | 'operators';
type SortOrder = 'asc' | 'desc';

interface SuburbItem {
  suburbs: string;
  post_code: string;
  state: string;
  primary_op: string[];
  secondary_op?: string;
  next_day: boolean | null;
  parent_lpo_id?: string;
  lat?: number;
  lng?: number;
}


export default function SuburbMappingClient() {
  const [franchisees, setFranchisees] = useState<Franchisee[]>([]);
  const [selectedFranchiseeId, setSelectedFranchiseeId] = useState<string>('');
  const [selectedFranchisee, setSelectedFranchisee] = useState<Franchisee | null>(null);
  
  const [operators, setOperators] = useState<Operator[]>([]);
  const [depots, setDepots] = useState<any[]>([]);
  const [linkedLPOs, setLinkedLPOs] = useState<{ id: string; companyName: string }[]>([]);
  const [allLPOs, setAllLPOs] = useState<{ id: string; companyName: string }[]>([]);
  const [loadingLPOs, setLoadingLPOs] = useState(false);
  
  const [loadingData, setLoadingData] = useState(true);
  const [saving, setSaving] = useState(false);
  const [activeTab, setActiveTab] = useState('main');
  
  // Local state for each type of suburbs
  const [mainTerritory, setMainTerritory] = useState<SuburbItem[]>([]);
  const [starTrackSuburbs, setStarTrackSuburbs] = useState<SuburbItem[]>([]);
  const [tgeSuburbs, setTgeSuburbs] = useState<SuburbItem[]>([]);
  const [ironMountainSuburbs, setIronMountainSuburbs] = useState<SuburbItem[]>([]);
  const [ausPostSuburbs, setAusPostSuburbs] = useState<SuburbItem[]>([]);
  
  // Local state for lodgement points
  const [expressLodgement, setExpressLodgement] = useState<LodgementPoint[]>([]);
  const [starTrackLodgement, setStarTrackLodgement] = useState<LodgementPoint[]>([]);
  
  // Autocomplete state
  const [autocomplete, setAutocomplete] = useState<google.maps.places.Autocomplete | null>(null);
  const [searchQuery, setSearchQuery] = useState('');
  
  // Selected depot to add
  const [selectedDepotToAdd, setSelectedDepotToAdd] = useState<string>('');

  // Sorting state for suburb tables and depot tables
  const [suburbSortField, setSuburbSortField] = useState<SuburbSortField | null>(null);
  const [suburbSortOrder, setSuburbSortOrder] = useState<SortOrder>('asc');
  const [depotSortField, setDepotSortField] = useState<DepotSortField | null>(null);
  const [depotSortOrder, setDepotSortOrder] = useState<SortOrder>('asc');

  const handleSuburbSort = (field: SuburbSortField) => {
    if (suburbSortField === field) {
      setSuburbSortOrder(prev => (prev === 'asc' ? 'desc' : 'asc'));
    } else {
      setSuburbSortField(field);
      setSuburbSortOrder('asc');
    }
  };

  const handleDepotSort = (field: DepotSortField) => {
    if (depotSortField === field) {
      setDepotSortOrder(prev => (prev === 'asc' ? 'desc' : 'asc'));
    } else {
      setDepotSortField(field);
      setDepotSortOrder('asc');
    }
  };

  const { toast } = useToast();
  
  const { isLoaded, loadError } = useGoogleMapsScript();

  // Load all franchisees & depots initially
  useEffect(() => {
    async function init() {
      try {
        const franchiseesData = await getAllFranchisees();
        franchiseesData.sort((a, b) => (a.name || '').localeCompare(b.name || ''));
        setFranchisees(franchiseesData);
        
        // Fetch depots
        const depotsSnap = await getDocs(collection(firestore, 'partner_locations'));
        const depotsList = depotsSnap.docs.map(d => ({ id: d.id, ...d.data() }));
        setDepots(depotsList);

        // Fetch all LPO parents across system as catalog fallback
        getAllLpoParents()
          .then(list => setAllLPOs(list))
          .catch(err => console.error('Failed to load all LPO parents:', err));
      } catch (err) {
        console.error('Failed to load initial data:', err);
        toast({ variant: 'destructive', title: 'Error', description: 'Failed to load initial configuration data' });
      } finally {
        setLoadingData(false);
      }
    }
    init();
  }, [toast]);

  // Load franchisee specific data when selected Franchisee changes
  useEffect(() => {
    if (!selectedFranchiseeId) {
      setSelectedFranchisee(null);
      setOperators([]);
      setLinkedLPOs([]);
      clearMappingStates();
      return;
    }

    const franchisee = franchisees.find(f => String(f.internalId) === String(selectedFranchiseeId)) || null;
    setSelectedFranchisee(franchisee);

    let cancelled = false;
    
    if (franchisee) {
      // Load operators (including operators linked to multiple franchisees)
      getOperatorsForFranchisee(franchisee.internalId, {
        franchiseeName: franchisee.name,
        aliasIds: [franchisee.id, (franchisee as any).prospectPlusId],
      }).then(ops => {
        if (!cancelled) {
          setOperators(ops);
        }
      });
      
      // Load linked LPO Parents for this franchisee
      setLoadingLPOs(true);
      getLpoParentsForFranchisee(franchisee)
        .then(lpos => {
          setLinkedLPOs(lpos);
        })
        .catch(err => {
          console.error('Failed to load linked LPOs:', err);
          setLinkedLPOs([]);
        })
        .finally(() => {
          setLoadingLPOs(false);
        });
      
      // Set mapped suburb lists
      setMainTerritory(parseSuburbList(franchisee.territoryJson));
      setStarTrackSuburbs(parseSuburbList(franchisee.starTrackSuburbsJson));
      setTgeSuburbs(parseSuburbList(franchisee.tgeSuburbsJSON));
      setIronMountainSuburbs(parseSuburbList(franchisee.ironMountainSuburbsJson));
      setAusPostSuburbs(parseSuburbList(franchisee.ausPostSuburbsJson));
      
      // Parse lodgement points
      setExpressLodgement(parseLodgementPoints(franchisee.mpExpressLodgementPoints, depots));
      setStarTrackLodgement(parseLodgementPoints(franchisee.starTrackLodgementPoints, depots));
    }

    return () => {
      cancelled = true;
    };
  }, [selectedFranchiseeId, franchisees, depots]);

  const clearMappingStates = () => {
    setMainTerritory([]);
    setStarTrackSuburbs([]);
    setTgeSuburbs([]);
    setIronMountainSuburbs([]);
    setAusPostSuburbs([]);
    setExpressLodgement([]);
    setStarTrackLodgement([]);
  };

  const sanitizeSuburbItem = (item: any): SuburbItem => {
    if (!item || typeof item !== 'object') {
      return {
        suburbs: '',
        post_code: '',
        state: '',
        primary_op: [],
        secondary_op: '',
        next_day: false,
        parent_lpo_id: '',
      };
    }
    let primary_op: string[] = [];
    if (Array.isArray(item.primary_op)) {
      primary_op = item.primary_op;
    } else if (typeof item.primary_op === 'string' && item.primary_op) {
      primary_op = [item.primary_op];
    }
    let secondary_op = '';
    if (typeof item.secondary_op === 'string') {
      secondary_op = item.secondary_op;
    } else if (Array.isArray(item.secondary_op)) {
      secondary_op = item.secondary_op.map((op: any) => typeof op === 'object' && op !== null ? (op.name || op.franchisee || op.id || JSON.stringify(op)) : String(op)).join(', ');
    } else if (typeof item.secondary_op === 'object' && item.secondary_op !== null) {
      secondary_op = item.secondary_op.name || item.secondary_op.franchisee || item.secondary_op.id || JSON.stringify(item.secondary_op);
    }

    return {
      suburbs: item.suburbs || '',
      post_code: item.post_code || '',
      state: item.state || '',
      primary_op,
      secondary_op,
      next_day: item.next_day ?? false,
      parent_lpo_id: item.parent_lpo_id || '',
      lat: item.lat,
      lng: item.lng
    };
  };

  const parseSuburbList = (raw: any): SuburbItem[] => {
    if (!raw) return [];
    let parsed: any = raw;
    if (typeof raw === 'string') {
      try {
        parsed = JSON.parse(raw);
      } catch {
        parsed = [];
      }
    }

    let arrayData: any[] = [];
    if (Array.isArray(parsed)) {
      arrayData = parsed;
    } else if (parsed && typeof parsed === 'object') {
      if (parsed.suburbs || parsed.post_code || parsed.state) {
        arrayData = [parsed];
      } else {
        const values = Object.values(parsed);
        if (values.length > 0 && typeof values[0] === 'object') {
          arrayData = values;
        }
      }
    }

    return arrayData.map(sanitizeSuburbItem);
  };

  const parseLodgementPoints = (pts: any, depotsList: any[] = [], opsList: any[] = []): LodgementPoint[] => {
    return parseAndEnrichLodgementPoints(pts, depotsList, opsList.length > 0 ? opsList : operators);
  };

  // Clone Main Territory to TGE (Express)
  const handleCloneMainToTGE = () => {
    setTgeSuburbs([...mainTerritory]);
    toast({ title: 'Success', description: 'Copied Main Franchisee Territory mapping to TGE Express' });
  };

  // Google Places Autocomplete handling
  const onAutocompleteLoad = (autocompleteInstance: google.maps.places.Autocomplete) => {
    setAutocomplete(autocompleteInstance);
  };

  const onPlaceChanged = () => {
    if (!autocomplete) return;
    const place = autocomplete.getPlace();
    if (!place.address_components || !place.geometry?.location) return;

    let suburb = '';
    let state = '';
    let postcode = '';
    let street = '';

    // Try to extract street details
    let streetNumber = '';
    let route = '';

    for (const comp of place.address_components) {
      if (comp.types.includes('street_number')) {
        streetNumber = comp.long_name;
      }
      if (comp.types.includes('route')) {
        route = comp.long_name;
      }
      if (comp.types.includes('locality')) {
        suburb = comp.long_name;
      }
      if (comp.types.includes('administrative_area_level_1')) {
        state = comp.short_name;
      }
      if (comp.types.includes('postal_code')) {
        postcode = comp.long_name;
      }
    }

    if (route) {
      street = streetNumber ? `${streetNumber} ${route}` : route;
    }

    // Name is the street if available, otherwise suburb
    const name = street ? `${street}, ${suburb}` : suburb;
    const lat = place.geometry.location.lat();
    const lng = place.geometry.location.lng();

    if (!suburb && !street) {
      toast({ variant: 'destructive', title: 'Invalid Location', description: 'Could not extract suburb or street information.' });
      return;
    }

    // Determine default parent LPO for AusPost suburbs:
    // If there is only 1 linked LPO for this franchisee, pre-fill it!
    // Or if one of the linked LPOs matches the suburb name, pre-fill it!
    let defaultLpoParentId = '';
    if (activeTab === 'aus_post') {
      if (linkedLPOs.length === 1) {
        defaultLpoParentId = linkedLPOs[0].id;
      } else if (linkedLPOs.length > 1) {
        const match = linkedLPOs.find(l => 
          suburb && l.companyName.toLowerCase().includes(suburb.toLowerCase())
        );
        if (match) defaultLpoParentId = match.id;
      }
    }

    const newItem: SuburbItem = {
      suburbs: name,
      post_code: postcode || '',
      state: state || '',
      primary_op: [],
      next_day: false,
      parent_lpo_id: defaultLpoParentId,
      lat,
      lng
    };

    // Add to current tab
    if (activeTab === 'main') {
      if (mainTerritory.some(i => i.suburbs === newItem.suburbs && i.post_code === newItem.post_code)) return;
      setMainTerritory([...mainTerritory, newItem]);
    } else if (activeTab === 'star_track') {
      if (starTrackSuburbs.some(i => i.suburbs === newItem.suburbs && i.post_code === newItem.post_code)) return;
      setStarTrackSuburbs([...starTrackSuburbs, newItem]);
    } else if (activeTab === 'tge') {
      if (tgeSuburbs.some(i => i.suburbs === newItem.suburbs && i.post_code === newItem.post_code)) return;
      setTgeSuburbs([...tgeSuburbs, newItem]);
    } else if (activeTab === 'iron_mountain') {
      if (ironMountainSuburbs.some(i => i.suburbs === newItem.suburbs && i.post_code === newItem.post_code)) return;
      setIronMountainSuburbs([...ironMountainSuburbs, newItem]);
    } else if (activeTab === 'aus_post') {
      if (ausPostSuburbs.some(i => i.suburbs === newItem.suburbs && i.post_code === newItem.post_code)) return;
      setAusPostSuburbs([...ausPostSuburbs, newItem]);
    }

    setSearchQuery('');
    toast({ title: 'Added', description: `Successfully added ${name}` });
  };

  const handleRemoveSuburb = (index: number, type: string) => {
    if (type === 'main') {
      setMainTerritory(mainTerritory.filter((_, i) => i !== index));
    } else if (type === 'star_track') {
      setStarTrackSuburbs(starTrackSuburbs.filter((_, i) => i !== index));
    } else if (type === 'tge') {
      setTgeSuburbs(tgeSuburbs.filter((_, i) => i !== index));
    } else if (type === 'iron_mountain') {
      setIronMountainSuburbs(ironMountainSuburbs.filter((_, i) => i !== index));
    } else if (type === 'aus_post') {
      setAusPostSuburbs(ausPostSuburbs.filter((_, i) => i !== index));
    }
  };

  const handleUpdateSuburbOperators = (index: number, type: string, operatorIds: string[]) => {
    const updater = (list: SuburbItem[]) => {
      const updated = [...list];
      updated[index] = { ...updated[index], primary_op: operatorIds };
      return updated;
    };
    if (type === 'main') setMainTerritory(updater(mainTerritory));
    else if (type === 'star_track') setStarTrackSuburbs(updater(starTrackSuburbs));
    else if (type === 'tge') setTgeSuburbs(updater(tgeSuburbs));
    else if (type === 'iron_mountain') setIronMountainSuburbs(updater(ironMountainSuburbs));
    else if (type === 'aus_post') setAusPostSuburbs(updater(ausPostSuburbs));
  };

  const handleUpdateLPOParent = (index: number, type: string, parentId: string) => {
    const updater = (list: SuburbItem[]) => {
      const updated = [...list];
      updated[index] = { ...updated[index], parent_lpo_id: parentId };
      return updated;
    };
    if (type === 'main') setMainTerritory(updater(mainTerritory));
    else if (type === 'star_track') setStarTrackSuburbs(updater(starTrackSuburbs));
    else if (type === 'tge') setTgeSuburbs(updater(tgeSuburbs));
    else if (type === 'iron_mountain') setIronMountainSuburbs(updater(ironMountainSuburbs));
    else if (type === 'aus_post') setAusPostSuburbs(updater(ausPostSuburbs));
  };

  const handleUpdateNextDay = (index: number, type: string, nextDay: boolean) => {
    const updater = (list: SuburbItem[]) => {
      const updated = [...list];
      updated[index] = { ...updated[index], next_day: nextDay };
      return updated;
    };
    if (type === 'main') setMainTerritory(updater(mainTerritory));
    else if (type === 'star_track') setStarTrackSuburbs(updater(starTrackSuburbs));
    else if (type === 'tge') setTgeSuburbs(updater(tgeSuburbs));
    else if (type === 'iron_mountain') setIronMountainSuburbs(updater(ironMountainSuburbs));
    else if (type === 'aus_post') setAusPostSuburbs(updater(ausPostSuburbs));
  };

  // Add Depot Lodgement point
  const handleAddDepot = (isExpress: boolean) => {
    if (!selectedDepotToAdd) return;
    const depotInfo = depots.find(d => d.id === selectedDepotToAdd);
    if (!depotInfo) return;

    const newItem: LodgementPoint = {
      depotId: depotInfo.internalId || depotInfo.id,
      name: depotInfo.name || '',
      suburb: depotInfo.suburb || '',
      postcode: depotInfo.postCode || '',
      state: depotInfo.state || '',
      operators: []
    };

    if (isExpress) {
      if (expressLodgement.some(d => d.depotId === newItem.depotId)) return;
      setExpressLodgement([...expressLodgement, newItem]);
    } else {
      if (starTrackLodgement.some(d => d.depotId === newItem.depotId)) return;
      setStarTrackLodgement([...starTrackLodgement, newItem]);
    }
    setSelectedDepotToAdd('');
    toast({ title: 'Depot Added', description: `Successfully added lodgement point: ${newItem.name}` });
  };

  const handleRemoveDepot = (index: number, isExpress: boolean) => {
    if (isExpress) {
      setExpressLodgement(expressLodgement.filter((_, i) => i !== index));
    } else {
      setStarTrackLodgement(starTrackLodgement.filter((_, i) => i !== index));
    }
  };

  const handleUpdateDepotOperators = (index: number, isExpress: boolean, operatorIds: string[]) => {
    if (isExpress) {
      const updated = [...expressLodgement];
      updated[index] = { ...updated[index], operators: operatorIds, operatorId: operatorIds[0] || '' };
      setExpressLodgement(updated);
    } else {
      const updated = [...starTrackLodgement];
      updated[index] = { ...updated[index], operators: operatorIds, operatorId: operatorIds[0] || '' };
      setStarTrackLodgement(updated);
    }
  };

  // Save all franchisee modifications
  const handleSave = async () => {
    if (!selectedFranchisee) return;
    setSaving(true);
    try {
      let targetDocId = selectedFranchisee.id || selectedFranchisee.internalId;
      let docRef = doc(firestore, 'franchisees', targetDocId);

      // Verify docRef exists or perform fallback query resolution
      try {
        const docSnap = await getDoc(docRef);
        if (!docSnap.exists()) {
          if (selectedFranchisee.internalId) {
            const altRef = doc(firestore, 'franchisees', selectedFranchisee.internalId);
            const altSnap = await getDoc(altRef);
            if (altSnap.exists()) {
              docRef = altRef;
            } else {
              const qI = query(collection(firestore, 'franchisees'), where('internalId', '==', selectedFranchisee.internalId));
              const qISnap = await getDocs(qI);
              if (!qISnap.empty) {
                docRef = qISnap.docs[0].ref;
              } else if (selectedFranchisee.name) {
                const qN = query(collection(firestore, 'franchisees'), where('name', '==', selectedFranchisee.name));
                const qNSnap = await getDocs(qN);
                if (!qNSnap.empty) {
                  docRef = qNSnap.docs[0].ref;
                }
              }
            }
          }
        }
      } catch (e) {
        console.warn('Doc check fallback error:', e);
      }
      
      const payload: any = {
        territoryJson: mainTerritory.map(item => ({
          ...item,
          primary_op: item.primary_op
        })),
        starTrackSuburbsJson: starTrackSuburbs.map(item => ({
          ...item,
          primary_op: item.primary_op
        })),
        tgeSuburbsJSON: tgeSuburbs.map(item => ({
          ...item,
          primary_op: item.primary_op
        })),
        ironMountainSuburbsJson: ironMountainSuburbs.map(item => ({
          ...item,
          primary_op: item.primary_op
        })),
        ausPostSuburbsJson: ausPostSuburbs.map(item => ({
          ...item,
          primary_op: item.primary_op
        })),
        mpExpressLodgementPoints: expressLodgement.map(pt => ({
          depotId: pt.depotId,
          name: pt.name,
          suburb: pt.suburb,
          postcode: pt.postcode,
          state: pt.state,
          operators: pt.operators,
          operatorId: pt.operators[0] || ''
        })),
        starTrackLodgementPoints: starTrackLodgement.map(pt => ({
          depotId: pt.depotId,
          name: pt.name,
          suburb: pt.suburb,
          postcode: pt.postcode,
          state: pt.state,
          operators: pt.operators,
          operatorId: pt.operators[0] || ''
        })),
        updatedAt: new Date().toISOString()
      };

      await setDoc(docRef, payload, { merge: true });
      
      toast({ title: 'Success', description: 'Franchisee suburb mapping and lodgement points saved successfully!' });
    } catch (err) {
      console.error('Failed to save franchisee mappings:', err);
      toast({ variant: 'destructive', title: 'Error', description: 'Failed to save franchisee changes to Firestore' });
    } finally {
      setSaving(false);
    }
  };

  if (loadingData) {
    return (
      <div className="flex h-64 items-center justify-center">
        <Loader />
      </div>
    );
  }

  return (
    <div className="p-6 space-y-6 flex flex-col h-full overflow-y-auto">
      <div className="flex flex-col sm:flex-row justify-between items-start sm:items-center gap-4 bg-slate-50 p-4 rounded-lg border border-slate-200">
        <div className="w-full sm:w-80">
          <label className="text-sm font-medium text-slate-700 block mb-1">Select Franchisee</label>
          <Select value={selectedFranchiseeId} onValueChange={setSelectedFranchiseeId}>
            <SelectTrigger className="w-full bg-white border border-slate-300">
              <SelectValue placeholder="Choose a franchisee..." />
            </SelectTrigger>
            <SelectContent>
              {franchisees.map(f => (
                <SelectItem key={f.internalId} value={f.internalId}>
                  {f.name || f.internalId}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>

        {selectedFranchisee && (
          <Button onClick={handleSave} disabled={saving} className="bg-[#095c7b] hover:bg-[#07475d] text-white">
            {saving ? 'Saving...' : 'Save All Changes'}
          </Button>
        )}
      </div>

      {!selectedFranchisee ? (
        <div className="flex-1 flex flex-col items-center justify-center text-slate-400 p-12 border-2 border-dashed border-slate-200 rounded-xl">
          <MapPin className="w-12 h-12 mb-2 text-slate-300" />
          <p className="text-lg font-medium">No Franchisee Selected</p>
          <p className="text-sm text-slate-400">Select a franchisee from the dropdown above to manage mappings.</p>
        </div>
      ) : (
        <div className="space-y-6">
          {/* Main Suburb Mapping / Autocomplete Section */}
          {activeTab !== 'lodgements' && (
            <Card className="border border-slate-200 shadow-sm">
              <CardHeader className="pb-3">
                <CardTitle className="text-base font-semibold text-slate-800">Add Street or Suburb mapping</CardTitle>
                <CardDescription>Search using Google Autocomplete and add it to the active mapping tab below.</CardDescription>
              </CardHeader>
              <CardContent>
                {isLoaded ? (
                  <Autocomplete
                    onLoad={onAutocompleteLoad}
                    onPlaceChanged={onPlaceChanged}
                    options={{ componentRestrictions: { country: 'au' } }}
                  >
                    <div className="relative">
                      <Input
                        placeholder="Search for street address or suburb..."
                        value={searchQuery}
                        onChange={(e) => setSearchQuery(e.target.value)}
                        className="pl-10 w-full"
                      />
                      <MapPin className="absolute left-3 top-3 w-4 h-4 text-slate-400" />
                    </div>
                  </Autocomplete>
                ) : (
                  <div className="h-10 bg-slate-100 animate-pulse rounded" />
                )}
              </CardContent>
            </Card>
          )}

          <Tabs value={activeTab} onValueChange={setActiveTab} className="w-full">
            <TabsList className="grid grid-cols-2 md:grid-cols-6 gap-2 bg-slate-100 p-1 rounded-lg h-auto">
              <TabsTrigger value="main" className="group gap-1.5">
                <span>Main Territory</span>
                <Badge variant="secondary" className="px-1.5 py-0 text-[11px] font-semibold bg-slate-200/80 text-slate-700 group-data-[state=active]:bg-white/90 group-data-[state=active]:text-slate-800">
                  {mainTerritory.length}
                </Badge>
              </TabsTrigger>
              <TabsTrigger value="star_track" className="group gap-1.5">
                <span>Premium (StarTrack)</span>
                <Badge variant="secondary" className="px-1.5 py-0 text-[11px] font-semibold bg-slate-200/80 text-slate-700 group-data-[state=active]:bg-white/90 group-data-[state=active]:text-slate-800">
                  {starTrackSuburbs.length}
                </Badge>
              </TabsTrigger>
              <TabsTrigger value="tge" className="group gap-1.5">
                <span>Express (TGE)</span>
                <Badge variant="secondary" className="px-1.5 py-0 text-[11px] font-semibold bg-slate-200/80 text-slate-700 group-data-[state=active]:bg-white/90 group-data-[state=active]:text-slate-800">
                  {tgeSuburbs.length}
                </Badge>
              </TabsTrigger>
              <TabsTrigger value="iron_mountain" className="group gap-1.5">
                <span>Iron Mountain</span>
                <Badge variant="secondary" className="px-1.5 py-0 text-[11px] font-semibold bg-slate-200/80 text-slate-700 group-data-[state=active]:bg-white/90 group-data-[state=active]:text-slate-800">
                  {ironMountainSuburbs.length}
                </Badge>
              </TabsTrigger>
              <TabsTrigger value="aus_post" className="group gap-1.5">
                <span>LPO Suburbs</span>
                <Badge variant="secondary" className="px-1.5 py-0 text-[11px] font-semibold bg-slate-200/80 text-slate-700 group-data-[state=active]:bg-white/90 group-data-[state=active]:text-slate-800">
                  {ausPostSuburbs.length}
                </Badge>
              </TabsTrigger>
              <TabsTrigger value="lodgements">Lodgement Points</TabsTrigger>
            </TabsList>

            {/* Main Franchisee Territory Tab */}
            <TabsContent value="main" className="mt-4">
              {renderSuburbTable(mainTerritory, 'main')}
            </TabsContent>

            {/* Premium / StarTrack Tab */}
            <TabsContent value="star_track" className="mt-4">
              {renderSuburbTable(starTrackSuburbs, 'star_track')}
            </TabsContent>

            {/* Express / TGE Tab */}
            <TabsContent value="tge" className="mt-4">
              <div className="mb-4 flex justify-between items-center bg-amber-50 border border-amber-200 p-3 rounded-lg">
                <div className="flex items-center gap-2 text-amber-800 text-sm">
                  <Info className="w-4 h-4" />
                  <span>Clone/Copy territory map from main franchisee territory if not yet populated.</span>
                </div>
                <Button variant="outline" size="sm" onClick={handleCloneMainToTGE} className="border-amber-300 text-amber-900 hover:bg-amber-100 gap-1">
                  <Copy className="w-3.5 h-3.5" /> Clone Main Territory
                </Button>
              </div>
              {renderSuburbTable(tgeSuburbs, 'tge')}
            </TabsContent>

            {/* Iron Mountain Tab */}
            <TabsContent value="iron_mountain" className="mt-4">
              {renderSuburbTable(ironMountainSuburbs, 'iron_mountain')}
            </TabsContent>

            {/* LPO Tab */}
            <TabsContent value="aus_post" className="mt-4">
              {renderSuburbTable(ausPostSuburbs, 'aus_post')}
            </TabsContent>

            {/* Lodgement Points Tab */}
            <TabsContent value="lodgements" className="mt-4">
              <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
                {/* Express Lodgement */}
                <Card className="border border-slate-200">
                  <CardHeader>
                    <CardTitle className="text-base font-semibold">Express Lodgement Depots (TGE)</CardTitle>
                    <CardDescription>Select depots where Express products are lodged and which operators service them.</CardDescription>
                  </CardHeader>
                  <CardContent className="space-y-4">
                    {renderDepotSelector(true)}
                    {renderDepotTable(expressLodgement, true)}
                  </CardContent>
                </Card>

                {/* Premium Lodgement */}
                <Card className="border border-slate-200">
                  <CardHeader>
                    <CardTitle className="text-base font-semibold">Premium Lodgement Depots (StarTrack)</CardTitle>
                    <CardDescription>Select depots where Premium products are lodged and which operators service them.</CardDescription>
                  </CardHeader>
                  <CardContent className="space-y-4">
                    {renderDepotSelector(false)}
                    {renderDepotTable(starTrackLodgement, false)}
                  </CardContent>
                </Card>
              </div>
            </TabsContent>
          </Tabs>
        </div>
      )}
    </div>
  );

  // Helper to get sortable operator string
  function getOperatorsSortLabel(selectedIds: string[]) {
    if (!selectedIds || selectedIds.length === 0) return '';
    const selectedOps = operators.filter(o => selectedIds.some(id => String(id) === String(o.internalId)));
    if (selectedOps.length === 0) return '';
    if (operators.length > 0 && selectedOps.length === operators.length) {
      return `All Operators (${operators.length})`;
    }
    return selectedOps.map(o => `${o.givenNames || ''} ${o.surname || ''}`.trim()).join(', ');
  }

  // Helper to get sortable LPO parent name
  function getLPOParentSortLabel(parentId?: string) {
    if (!parentId || parentId === 'none') return '';
    const matched = linkedLPOs.find(l => l.id === parentId) || allLPOs.find(l => l.id === parentId);
    return matched ? matched.companyName : parentId;
  }

  function renderSuburbSortIcon(field: SuburbSortField) {
    if (suburbSortField !== field) {
      return <ArrowUpDown className="h-3.5 w-3.5 opacity-40 group-hover:opacity-100 shrink-0" />;
    }
    return suburbSortOrder === 'asc' ? (
      <ArrowUp className="h-3.5 w-3.5 text-[#095c7b] shrink-0" />
    ) : (
      <ArrowDown className="h-3.5 w-3.5 text-[#095c7b] shrink-0" />
    );
  }

  function renderDepotSortIcon(field: DepotSortField) {
    if (depotSortField !== field) {
      return <ArrowUpDown className="h-3.5 w-3.5 opacity-40 group-hover:opacity-100 shrink-0" />;
    }
    return depotSortOrder === 'asc' ? (
      <ArrowUp className="h-3.5 w-3.5 text-[#095c7b] shrink-0" />
    ) : (
      <ArrowDown className="h-3.5 w-3.5 text-[#095c7b] shrink-0" />
    );
  }

  // Suburb mapping rendering helper
  function renderSuburbTable(list: SuburbItem[], type: string) {
    const otherLPOs = allLPOs.filter(al => !linkedLPOs.some(ll => ll.id === al.id));

    const indexedList = list.map((item, originalIndex) => ({ item, originalIndex }));
    if (suburbSortField) {
      const dir = suburbSortOrder === 'asc' ? 1 : -1;
      indexedList.sort((a, b) => {
        let cmp = 0;
        switch (suburbSortField) {
          case 'suburbs':
            cmp = (a.item.suburbs || '').localeCompare(b.item.suburbs || '', undefined, { sensitivity: 'base' });
            break;
          case 'post_code':
            cmp = (a.item.post_code || '').localeCompare(b.item.post_code || '', undefined, { numeric: true, sensitivity: 'base' });
            break;
          case 'state':
            cmp = (a.item.state || '').localeCompare(b.item.state || '', undefined, { sensitivity: 'base' });
            break;
          case 'operators':
            cmp = getOperatorsSortLabel(a.item.primary_op).localeCompare(
              getOperatorsSortLabel(b.item.primary_op),
              undefined,
              { numeric: true, sensitivity: 'base' }
            );
            break;
          case 'parent_lpo_id':
            cmp = getLPOParentSortLabel(a.item.parent_lpo_id).localeCompare(
              getLPOParentSortLabel(b.item.parent_lpo_id),
              undefined,
              { sensitivity: 'base' }
            );
            break;
          case 'next_day':
            cmp = Number(Boolean(a.item.next_day)) - Number(Boolean(b.item.next_day));
            break;
        }
        if (cmp !== 0) return cmp * dir;
        return a.originalIndex - b.originalIndex;
      });
    }

    return (
      <Card className="border border-slate-200 shadow-sm">
        <CardContent className="p-0">
          <Table>
            <TableHeader className="bg-slate-50">
              <TableRow>
                <TableHead
                  className="w-1/3 cursor-pointer hover:bg-slate-100 transition-colors select-none group"
                  onClick={() => handleSuburbSort('suburbs')}
                >
                  <div className="flex items-center gap-1.5">
                    <span>Street / Suburb</span>
                    {renderSuburbSortIcon('suburbs')}
                  </div>
                </TableHead>
                <TableHead
                  className="cursor-pointer hover:bg-slate-100 transition-colors select-none group"
                  onClick={() => handleSuburbSort('post_code')}
                >
                  <div className="flex items-center gap-1.5">
                    <span>Postcode</span>
                    {renderSuburbSortIcon('post_code')}
                  </div>
                </TableHead>
                <TableHead
                  className="cursor-pointer hover:bg-slate-100 transition-colors select-none group"
                  onClick={() => handleSuburbSort('state')}
                >
                  <div className="flex items-center gap-1.5">
                    <span>State</span>
                    {renderSuburbSortIcon('state')}
                  </div>
                </TableHead>
                <TableHead
                  className="cursor-pointer hover:bg-slate-100 transition-colors select-none group"
                  onClick={() => handleSuburbSort('operators')}
                >
                  <div className="flex items-center gap-1.5">
                    <span>Operators</span>
                    {renderSuburbSortIcon('operators')}
                  </div>
                </TableHead>
                {type === 'aus_post' && (
                  <TableHead
                    className="cursor-pointer hover:bg-slate-100 transition-colors select-none group"
                    onClick={() => handleSuburbSort('parent_lpo_id')}
                  >
                    <div className="flex items-center gap-1.5">
                      <span>LPO Parent</span>
                      {renderSuburbSortIcon('parent_lpo_id')}
                    </div>
                  </TableHead>
                )}
                <TableHead
                  className="text-center cursor-pointer hover:bg-slate-100 transition-colors select-none group"
                  onClick={() => handleSuburbSort('next_day')}
                >
                  <div className="flex items-center justify-center gap-1.5">
                    <span>Next Day</span>
                    {renderSuburbSortIcon('next_day')}
                  </div>
                </TableHead>
                <TableHead className="w-[80px] text-center">Action</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {indexedList.length === 0 ? (
                <TableRow>
                  <TableCell colSpan={type === 'aus_post' ? 7 : 6} className="text-center py-8 text-slate-400">
                    No mapping items added. Use the input box above to search and add.
                  </TableCell>
                </TableRow>
              ) : (
                indexedList.map(({ item, originalIndex }) => (
                  <TableRow key={`${item.suburbs}-${item.post_code}-${originalIndex}`}>
                    <TableCell className="font-medium text-slate-700">{item.suburbs}</TableCell>
                    <TableCell>{item.post_code}</TableCell>
                    <TableCell className="uppercase">{item.state}</TableCell>
                    <TableCell>
                      {renderOperatorPopover(item.primary_op, (selectedIds) => handleUpdateSuburbOperators(originalIndex, type, selectedIds))}
                    </TableCell>
                    {type === 'aus_post' && (
                      <TableCell>
                        {loadingLPOs ? (
                          <div className="flex items-center space-x-2 text-xs text-slate-400">
                            <Loader className="w-3.5 h-3.5 animate-spin" />
                            <span>Loading LPO parents...</span>
                          </div>
                        ) : (
                          <Select
                            value={item.parent_lpo_id || 'none'}
                            onValueChange={(val) => handleUpdateLPOParent(originalIndex, type, val === 'none' ? '' : val)}
                          >
                            <SelectTrigger className="w-56 bg-white border border-slate-200 text-xs">
                              <SelectValue placeholder="Select Parent..." />
                            </SelectTrigger>
                            <SelectContent className="max-h-72">
                              <SelectItem value="none">None</SelectItem>
                              {linkedLPOs.length > 0 && (
                                <SelectGroup>
                                  <SelectLabel className="text-[10px] font-bold text-emerald-800 bg-emerald-50 px-2 py-1 uppercase tracking-wider">
                                    Franchisee LPOs ({linkedLPOs.length})
                                  </SelectLabel>
                                  {linkedLPOs.map(lpo => (
                                    <SelectItem key={`linked-${lpo.id}`} value={lpo.id} className="text-xs font-medium">
                                      {lpo.companyName}
                                    </SelectItem>
                                  ))}
                                </SelectGroup>
                              )}
                              {otherLPOs.length > 0 && (
                                <SelectGroup>
                                  <SelectLabel className="text-[10px] font-bold text-slate-500 bg-slate-50 px-2 py-1 uppercase tracking-wider">
                                    {linkedLPOs.length > 0 ? 'Other Network LPOs' : 'Available LPO Parents'} ({otherLPOs.length})
                                  </SelectLabel>
                                  {otherLPOs.map(lpo => (
                                    <SelectItem key={`all-${lpo.id}`} value={lpo.id} className="text-xs text-slate-600">
                                      {lpo.companyName}
                                    </SelectItem>
                                  ))}
                                </SelectGroup>
                              )}
                              {item.parent_lpo_id &&
                               !linkedLPOs.some(l => l.id === item.parent_lpo_id) &&
                               !otherLPOs.some(l => l.id === item.parent_lpo_id) && (
                                <SelectItem value={item.parent_lpo_id} className="text-xs font-mono">
                                  {item.parent_lpo_id}
                                </SelectItem>
                              )}
                            </SelectContent>
                          </Select>
                        )}
                      </TableCell>
                    )}
                    <TableCell className="text-center">
                      <Checkbox
                        checked={!!item.next_day}
                        onCheckedChange={(checked) => handleUpdateNextDay(originalIndex, type, !!checked)}
                      />
                    </TableCell>
                    <TableCell className="text-center">
                      <Button variant="ghost" size="icon" onClick={() => handleRemoveSuburb(originalIndex, type)} className="text-rose-500 hover:text-rose-700 hover:bg-rose-50">
                        <Trash2 className="w-4 h-4" />
                      </Button>
                    </TableCell>
                  </TableRow>
                ))
              )}
            </TableBody>
          </Table>
        </CardContent>
      </Card>
    );
  }

  // Operator popover picker
  function renderOperatorPopover(selectedIds: string[], onChange: (ids: string[]) => void) {
    const selectedOps = operators.filter(o => selectedIds.some(id => String(id) === String(o.internalId)));
    const isAllSelected = operators.length > 0 && selectedOps.length === operators.length;

    const handleToggleAll = () => {
      if (isAllSelected) {
        onChange([]);
      } else {
        onChange(operators.map(o => String(o.internalId)));
      }
    };
    
    return (
      <Popover>
        <PopoverTrigger asChild>
          <Button variant="outline" size="sm" className="h-9 w-full min-w-[180px] max-w-[260px] justify-between text-left bg-white font-normal border-slate-200 hover:border-slate-300 shadow-sm px-2.5">
            <div className="flex items-center gap-1 overflow-hidden truncate mr-1">
              {selectedOps.length === 0 ? (
                <span className="text-slate-400 text-xs">Select Operators...</span>
              ) : isAllSelected ? (
                <Badge variant="secondary" className="text-[11px] py-0.5 px-2 bg-emerald-50 text-emerald-700 border border-emerald-200 font-medium shrink-0">
                  All Operators ({operators.length})
                </Badge>
              ) : selectedOps.length === 1 ? (
                <Badge variant="secondary" className="text-[11px] py-0.5 px-2 bg-slate-100 text-slate-700 border border-slate-200 font-medium truncate">
                  {selectedOps[0].givenNames} {selectedOps[0].surname}
                </Badge>
              ) : (
                <>
                  <Badge variant="secondary" className="text-[11px] py-0.5 px-2 bg-slate-100 text-slate-700 border border-slate-200 font-medium truncate max-w-[120px]">
                    {selectedOps[0].givenNames} {selectedOps[0].surname}
                  </Badge>
                  <Badge variant="outline" className="text-[10px] py-0 px-1.5 bg-slate-50 text-slate-500 border-slate-200 font-semibold shrink-0">
                    +{selectedOps.length - 1}
                  </Badge>
                </>
              )}
            </div>
            <ChevronDown className="w-3.5 h-3.5 text-slate-400 shrink-0 ml-1" />
          </Button>
        </PopoverTrigger>
        <PopoverContent className="w-60 p-2 bg-white shadow-lg border border-slate-200 rounded-lg" align="start">
          {operators.length > 0 && (
            <div className="flex items-center justify-between px-1.5 pb-2 mb-1 border-b border-slate-100">
              <span className="text-[11px] font-semibold text-slate-500 uppercase tracking-wider">
                {selectedOps.length} of {operators.length} Selected
              </span>
              <button
                type="button"
                onClick={handleToggleAll}
                className="text-[11px] font-medium text-[#095c7b] hover:underline"
              >
                {isAllSelected ? 'Deselect All' : 'Select All'}
              </button>
            </div>
          )}
          <div className="space-y-0.5 max-h-52 overflow-y-auto">
            {operators.length === 0 ? (
              <div className="p-3 text-xs text-slate-400 text-center">No operators available</div>
            ) : (
              operators.map(op => {
                const isSelected = selectedIds.some(id => String(id) === String(op.internalId));
                return (
                  <div
                    key={op.internalId}
                    className="flex items-center space-x-2 p-1.5 hover:bg-slate-50 rounded-md cursor-pointer text-xs select-none transition-colors"
                    onClick={() => {
                      const newIds = isSelected
                        ? selectedIds.filter(id => String(id) !== String(op.internalId))
                        : [...selectedIds, String(op.internalId)];
                      onChange(newIds);
                    }}
                  >
                    <div className={`w-4 h-4 border rounded flex items-center justify-center transition-colors ${isSelected ? 'bg-[#095c7b] border-[#095c7b] text-white' : 'border-slate-300 bg-white'}`}>
                      {isSelected && <Check className="w-3 h-3 stroke-[2.5]" />}
                    </div>
                    <span className="text-slate-700 font-medium">{op.givenNames} {op.surname}</span>
                  </div>
                );
              })
            )}
          </div>
        </PopoverContent>
      </Popover>
    );
  }

  // Depot Selector helper
  function renderDepotSelector(isExpress: boolean) {
    return (
      <div className="flex gap-2 items-center">
        <Select value={selectedDepotToAdd} onValueChange={setSelectedDepotToAdd}>
          <SelectTrigger className="flex-1 bg-white border border-slate-200">
            <SelectValue placeholder="Select a depot to add..." />
          </SelectTrigger>
          <SelectContent>
            {depots.map(d => (
              <SelectItem key={d.id} value={d.id}>
                {d.name || d.id} ({d.suburb || 'No Suburb'})
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
        <Button size="sm" onClick={() => handleAddDepot(isExpress)} className="bg-[#095c7b] hover:bg-[#07475d] text-white">
          <Plus className="w-4 h-4 mr-1" /> Add
        </Button>
      </div>
    );
  }

  // Depot Table rendering helper
  function renderDepotTable(list: LodgementPoint[], isExpress: boolean) {
    const indexedList = list.map((pt, originalIndex) => ({ pt, originalIndex }));
    if (depotSortField) {
      const dir = depotSortOrder === 'asc' ? 1 : -1;
      indexedList.sort((a, b) => {
        let cmp = 0;
        switch (depotSortField) {
          case 'name':
            cmp = (a.pt.name || '').localeCompare(b.pt.name || '', undefined, { sensitivity: 'base' });
            break;
          case 'location': {
            const locA = `${a.pt.suburb || ''}, ${a.pt.state || ''} ${a.pt.postcode || ''}`.trim();
            const locB = `${b.pt.suburb || ''}, ${b.pt.state || ''} ${b.pt.postcode || ''}`.trim();
            cmp = locA.localeCompare(locB, undefined, { numeric: true, sensitivity: 'base' });
            break;
          }
          case 'operators':
            cmp = getOperatorsSortLabel(a.pt.operators).localeCompare(
              getOperatorsSortLabel(b.pt.operators),
              undefined,
              { numeric: true, sensitivity: 'base' }
            );
            break;
        }
        if (cmp !== 0) return cmp * dir;
        return a.originalIndex - b.originalIndex;
      });
    }

    return (
      <Table className="border border-slate-100 rounded-lg overflow-hidden">
        <TableHeader className="bg-slate-50">
          <TableRow>
            <TableHead
              className="cursor-pointer hover:bg-slate-100 transition-colors select-none group"
              onClick={() => handleDepotSort('name')}
            >
              <div className="flex items-center gap-1.5">
                <span>Depot Name</span>
                {renderDepotSortIcon('name')}
              </div>
            </TableHead>
            <TableHead
              className="cursor-pointer hover:bg-slate-100 transition-colors select-none group"
              onClick={() => handleDepotSort('location')}
            >
              <div className="flex items-center gap-1.5">
                <span>Location</span>
                {renderDepotSortIcon('location')}
              </div>
            </TableHead>
            <TableHead
              className="cursor-pointer hover:bg-slate-100 transition-colors select-none group"
              onClick={() => handleDepotSort('operators')}
            >
              <div className="flex items-center gap-1.5">
                <span>Operators Lodging</span>
                {renderDepotSortIcon('operators')}
              </div>
            </TableHead>
            <TableHead className="w-[60px] text-center">Action</TableHead>
          </TableRow>
        </TableHeader>
        <TableBody>
          {indexedList.length === 0 ? (
            <TableRow>
              <TableCell colSpan={4} className="text-center py-6 text-slate-400 text-xs">
                No depots added yet.
              </TableCell>
            </TableRow>
          ) : (
            indexedList.map(({ pt, originalIndex }) => (
              <TableRow key={`${pt.depotId}-${originalIndex}`}>
                <TableCell className="font-semibold text-slate-700 text-xs">{pt.name}</TableCell>
                <TableCell className="text-xs text-slate-500">
                  {pt.suburb}, {pt.state} {pt.postcode}
                </TableCell>
                <TableCell>
                  {renderOperatorPopover(pt.operators, (selectedIds) => handleUpdateDepotOperators(originalIndex, isExpress, selectedIds))}
                </TableCell>
                <TableCell className="text-center">
                  <Button variant="ghost" size="icon" onClick={() => handleRemoveDepot(originalIndex, isExpress)} className="text-rose-500 hover:text-rose-700 hover:bg-rose-50 h-8 w-8">
                    <Trash2 className="w-3.5 h-3.5" />
                  </Button>
                </TableCell>
              </TableRow>
            ))
          )}
        </TableBody>
      </Table>
    );
  }
}
