"use client";

import React, { useState, useEffect } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle, DialogTrigger } from "@/components/ui/dialog";
import { Address, Contact, Lead } from "@/lib/types";
import { canChangeFranchisee, isFranchiseeRole } from "@/lib/lead-permissions";
import { createChildSiteLead, updateLeadDetails, getSiblingLeads, getLeadFromFirebase, getCompanyFromFirebase, getLastInvoicesForCompanies, getAllFranchisees } from "@/services/firebase";
import { PlusCircle, MapPin, Building, Loader2, Users, ArrowRight, Link2, Link2Off, Search, Receipt, FileText, Store, Sparkles } from "lucide-react";
import { DiscoverMultiSitesDialog } from "@/components/discover-multisites-dialog";
import { GoogleAddressInput } from "@/components/google-address-input";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { useToast } from "@/hooks/use-toast";
import { LeadStatusBadge } from "@/components/lead-status-badge";
import { Badge } from "@/components/ui/badge";
import { useAuth } from "@/hooks/use-auth";
import { InvoiceDetailsDialog } from "@/components/invoice-details-dialog";
import type { Invoice } from "@/lib/types";
import { Checkbox } from "@/components/ui/checkbox";
import {
    Table,
    TableBody,
    TableCell,
    TableHead,
    TableHeader,
    TableRow,
} from "@/components/ui/table";

interface MultiSiteManagerProps {
    lead: Lead;
    contacts: Contact[];
    onLocationsUpdated: () => void;
}

export function MultiSiteManager({ lead, contacts, onLocationsUpdated }: MultiSiteManagerProps) {
    const { toast } = useToast();
    const { userProfile, isSuperAdmin } = useAuth();
    const isFranchisee = isFranchiseeRole(userProfile);
    const roleStr = (userProfile?.activeRole || userProfile?.role || '').toLowerCase().trim();
    const canManageMultiSite = !isFranchisee && (isSuperAdmin || [
        'admin',
        'superadmin',
        'super user',
        'customer success',
        'customer service',
        'account manager',
        'account managers',
        'sales manager',
        'sales management',
        'outbound admin',
        'lead gen admin',
        'marketing specialist'
    ].some(r => roleStr.includes(r) || roleStr === r));

    const [isOpen, setIsOpen] = useState(false);
    const [isDiscoverOpen, setIsDiscoverOpen] = useState(false);
    const [isCreating, setIsCreating] = useState(false);
    const [unlinkingChildId, setUnlinkingChildId] = useState<string | null>(null);
    
    const [childLeads, setChildLeads] = useState<Lead[]>([]);
    const [parentLead, setParentLead] = useState<Lead | null>(null);
    const [loadingRelated, setLoadingRelated] = useState(false);
    const [invoicesMap, setInvoicesMap] = useState<Record<string, Invoice | null>>({});
    const [selectedInvoice, setSelectedInvoice] = useState<Invoice | null>(null);
    const [selectedInvoiceCompany, setSelectedInvoiceCompany] = useState<string>('');
    const [isInvoiceDialogOpen, setIsInvoiceDialogOpen] = useState(false);

    // Form state for new location
    const [customSiteName, setCustomSiteName] = useState("");
    const [companyEmail, setCompanyEmail] = useState("");
    const [companyPhone, setCompanyPhone] = useState("");
    const [notes, setNotes] = useState("");
    const [address1, setAddress1] = useState("");
    const [street, setStreet] = useState("");
    const [city, setCity] = useState("");
    const [state, setState] = useState("");
    const [zip, setZip] = useState("");
    const [lat, setLat] = useState<number | undefined>(undefined);
    const [lng, setLng] = useState<number | undefined>(undefined);
    
    // Form state for local contact details
    const [managerName, setManagerName] = useState("");
    const [managerTitle, setManagerTitle] = useState("");
    const [managerEmail, setManagerEmail] = useState("");
    const [managerPhone, setManagerPhone] = useState("");

    // Franchisee assignment state for Add Location dialog
    const [allFranchiseesList, setAllFranchiseesList] = useState<import('@/lib/types').Franchisee[]>([]);
    const [selectedFranchiseeId, setSelectedFranchiseeId] = useState<string>('435');
    const [selectedFranchiseeName, setSelectedFranchiseeName] = useState<string>('MailPlus Pty Ltd');
    const [franchiseeMatchReason, setFranchiseeMatchReason] = useState<string>('');
    const [showOverrideFranchisee, setShowOverrideFranchisee] = useState<boolean>(false);

    useEffect(() => {
        if (!isOpen) return;
        async function loadFrs() {
            try {
                const frs = await getAllFranchisees();
                setAllFranchiseesList(frs);
            } catch (err) {
                console.warn('Failed to load franchisees list:', err);
            }
        }
        loadFrs();
    }, [isOpen]);

    useEffect(() => {
        if (!isOpen) return;
        const cityTrimmed = city.trim();
        const cityUpper = cityTrimmed.toUpperCase();
        const stateUpper = state.trim().toUpperCase();
        const zipTrimmed = zip.trim();

        if (!cityUpper || !zipTrimmed) {
            setSelectedFranchiseeId('435');
            setSelectedFranchiseeName('MailPlus Pty Ltd');
            setFranchiseeMatchReason('Enter suburb and postcode to detect territory franchisee.');
            return;
        }

        const matches = allFranchiseesList.filter(f =>
            f.territoryJson?.some(t =>
                (t.suburbs?.toUpperCase() === cityUpper || (t.suburbs || '').toUpperCase().includes(cityUpper)) &&
                (!stateUpper || !t.state || t.state.toUpperCase() === stateUpper) &&
                String(t.post_code).trim() === zipTrimmed
            ) ||
            f.ausPostSuburbsJson?.some(t =>
                (t.suburbs?.toUpperCase() === cityUpper || (t.suburbs || '').toUpperCase().includes(cityUpper)) &&
                (!stateUpper || !t.state || t.state.toUpperCase() === stateUpper) &&
                String(t.post_code).trim() === zipTrimmed
            )
        );

        if (matches.length === 1) {
            const matchedName = matches[0].name || (matches[0] as any).franchiseeName || 'MailPlus Pty Ltd';
            const matchedId = matches[0].internalId || matches[0].id || '435';
            setSelectedFranchiseeId(matchedId);
            setSelectedFranchiseeName(matchedName);
            setFranchiseeMatchReason(`Matched territory for ${matchedName}.`);
        } else if (matches.length > 1) {
            setSelectedFranchiseeId('435');
            setSelectedFranchiseeName('MailPlus Pty Ltd');
            setFranchiseeMatchReason(`Multiple franchisees (${matches.map(m => m.name).join(', ')}) cover this area. Defaulted to MailPlus Pty Ltd.`);
        } else {
            setSelectedFranchiseeId('435');
            setSelectedFranchiseeName('MailPlus Pty Ltd');
            setFranchiseeMatchReason(`No territory matched for ${cityTrimmed} ${zipTrimmed}. Defaulted to MailPlus Pty Ltd (Out of Territory).`);
        }
    }, [city, state, zip, allFranchiseesList, isOpen]);

    // Linking parent state
    const [isLinkParentOpen, setIsLinkParentOpen] = useState(false);
    const [parentSearchQuery, setParentSearchQuery] = useState("");
    const [parentSearchResults, setParentSearchResults] = useState<any[]>([]);
    const [isSearchingParent, setIsSearchingParent] = useState(false);
    const [isSavingParent, setIsSavingParent] = useState(false);

    useEffect(() => {
        const loadRelatedLeads = async () => {
            if (!lead.id) return;
            setLoadingRelated(true);
            try {
                let resolvedParent: Lead | null = null;
                let resolvedChildren: Lead[] = [];

                if (lead.parentLeadId) {
                    // This is a child lead. Fetch the parent lead first.
                    resolvedParent = await getLeadFromFirebase(lead.parentLeadId);
                    if (!resolvedParent) {
                        resolvedParent = await getCompanyFromFirebase(lead.parentLeadId);
                    }
                    setParentLead(resolvedParent);

                    // Fetch sibling leads (other children of the parent)
                    const siblings = await getSiblingLeads(lead.parentLeadId);
                    resolvedChildren = siblings.filter(s => s.id !== lead.id && s.id !== lead.parentLeadId && !s.isParentLead);
                    setChildLeads(resolvedChildren);
                } else {
                    // This is a parent lead. Fetch child leads.
                    setParentLead(null);
                    const allChildren = await getSiblingLeads(lead.id);
                    resolvedChildren = allChildren.filter(s => s.id !== lead.id && !(s.isParentLead && s.id === lead.id));
                    setChildLeads(resolvedChildren);
                }

                // Fetch invoices for any signed customers in this family
                const allFamily = [...resolvedChildren, resolvedParent || lead].filter(Boolean);
                const signedIds = allFamily
                    .filter(l => l && (l.customerStatus === 'Signed Customer' || (l as any).status === 'Signed' || l.status === 'Won'))
                    .map(l => l!.id);

                if (signedIds.length > 0) {
                    try {
                        const invs = await getLastInvoicesForCompanies(signedIds);
                        setInvoicesMap(invs);
                    } catch (e) {
                        console.warn("Failed to fetch invoices for multi-site family:", e);
                    }
                }
            } catch (err) {
                console.error("Failed to load multi-site related leads:", err);
            } finally {
                setLoadingRelated(false);
            }
        };

        loadRelatedLeads();
    }, [lead.id, lead.parentLeadId]);

    // Parent search effect with debouncing
    useEffect(() => {
        if (parentSearchQuery.trim().length < 2) {
            setParentSearchResults([]);
            return;
        }

        setIsSearchingParent(true);
        const controller = new AbortController();

        const delayDebounce = setTimeout(() => {
            fetch(`/api/search?q=${encodeURIComponent(parentSearchQuery)}`, {
                signal: controller.signal
            })
                .then(res => res.json())
                .then(data => {
                    // Filter out current lead to prevent self-linking
                    const results = (data.results || []).filter((item: any) => item.id !== lead.id);
                    setParentSearchResults(results);
                })
                .catch(err => {
                    if (err.name !== 'AbortError') {
                        console.error('Parent search failed:', err);
                    }
                })
                .finally(() => {
                    setIsSearchingParent(false);
                });
        }, 300);

        return () => {
            clearTimeout(delayDebounce);
            controller.abort();
        };
    }, [parentSearchQuery, lead.id]);

    const handleLinkParent = async (parentId: string, parentName: string) => {
        if (isFranchisee) return;
        setIsSavingParent(true);
        try {
            await updateLeadDetails(lead.id, lead, { parentLeadId: parentId });
            toast({
                title: "Parent Customer Connected",
                description: `Successfully connected ${lead.companyName} as a child of ${parentName}.`,
            });
            setIsLinkParentOpen(false);
            setParentSearchQuery("");
            setParentSearchResults([]);
            onLocationsUpdated();
        } catch (error: any) {
            toast({
                title: "Error Linking Parent",
                description: error.message,
                variant: "destructive"
            });
        } finally {
            setIsSavingParent(false);
        }
    };

    // Linking child state
    const [isLinkChildOpen, setIsLinkChildOpen] = useState(false);
    const [childSearchQuery, setChildSearchQuery] = useState("");
    const [childSearchResults, setChildSearchResults] = useState<any[]>([]);
    const [isSearchingChild, setIsSearchingChild] = useState(false);
    const [isSavingChild, setIsSavingChild] = useState(false);
    const [selectedChildIds, setSelectedChildIds] = useState<string[]>([]);

    useEffect(() => {
        setSelectedChildIds([]);
    }, [childSearchQuery, isLinkChildOpen]);

    // Child search effect with debouncing
    useEffect(() => {
        if (childSearchQuery.trim().length < 2) {
            setChildSearchResults([]);
            return;
        }

        setIsSearchingChild(true);
        const controller = new AbortController();

        const delayDebounce = setTimeout(() => {
            fetch(`/api/search?q=${encodeURIComponent(childSearchQuery)}`, {
                signal: controller.signal
            })
                .then(res => res.json())
                .then(data => {
                    // Filter out current lead to prevent self-linking
                    const results = (data.results || []).filter((item: any) => item.id !== lead.id);
                    setChildSearchResults(results);
                })
                .catch(err => {
                    if (err.name !== 'AbortError') {
                        console.error('Child search failed:', err);
                    }
                })
                .finally(() => {
                    setIsSearchingChild(false);
                });
        }, 300);

        return () => {
            clearTimeout(delayDebounce);
            controller.abort();
        };
    }, [childSearchQuery, lead.id]);

    const handleLinkChild = async (childId: string, childName: string) => {
        if (isFranchisee) return;
        setIsSavingChild(true);
        try {
            // Fetch child details
            let childObj = await getLeadFromFirebase(childId);
            if (!childObj) {
                childObj = await getCompanyFromFirebase(childId);
            }
            if (!childObj) {
                throw new Error("Child customer not found in database.");
            }

            // Link the child to the parent (which is the current lead)
            await updateLeadDetails(childId, childObj, { parentLeadId: lead.id });

            // Also update parent lead's multiSiteLocations
            const newAddress: Address = childObj.address || {
                street: "",
                city: "",
                state: "",
                zip: "",
                country: "Australia"
            };
            const currentLocations = lead.multiSiteLocations || [];
            await updateLeadDetails(lead.id, lead, {
                multiSiteLocations: [...currentLocations, newAddress]
            });

            toast({
                title: "Child Customer Connected",
                description: `Successfully connected ${childName} as a child of ${lead.companyName}.`,
            });
            setIsLinkChildOpen(false);
            setChildSearchQuery("");
            setChildSearchResults([]);
            onLocationsUpdated();
        } catch (error: any) {
            toast({
                title: "Error Linking Child",
                description: error.message,
                variant: "destructive"
            });
        } finally {
            setIsSavingChild(false);
        }
    };

    const handleLinkMultipleChildren = async () => {
        if (isFranchisee || selectedChildIds.length === 0) return;
        setIsSavingChild(true);
        try {
            const currentLocations = [...(lead.multiSiteLocations || [])];
            let connectedCount = 0;

            for (const childId of selectedChildIds) {
                let childObj = await getLeadFromFirebase(childId);
                if (!childObj) {
                    childObj = await getCompanyFromFirebase(childId);
                }
                if (childObj) {
                    // Link the child to the parent
                    await updateLeadDetails(childId, childObj, { parentLeadId: lead.id });
                    
                    // Collect address
                    const newAddress: Address = childObj.address || {
                        street: "",
                        city: "",
                        state: "",
                        zip: "",
                        country: "Australia"
                    };
                    currentLocations.push(newAddress);
                    connectedCount++;
                }
            }

            // Update parent lead with all new locations
            await updateLeadDetails(lead.id, lead, {
                multiSiteLocations: currentLocations
            });

            toast({
                title: "Child Customers Connected",
                description: `Successfully connected ${connectedCount} child customer(s) to ${lead.companyName}.`,
            });
            setIsLinkChildOpen(false);
            setChildSearchQuery("");
            setChildSearchResults([]);
            setSelectedChildIds([]);
            onLocationsUpdated();
        } catch (error: any) {
            toast({
                title: "Error Linking Children",
                description: error.message,
                variant: "destructive"
            });
        } finally {
            setIsSavingChild(false);
        }
    };

    const handleUnlinkParent = async () => {
        if (!canManageMultiSite) {
            toast({
                title: "Permission Denied",
                description: "Disconnecting multi-site locations requires Customer Success, Account Manager, Sales Manager, or Admin permissions.",
                variant: "destructive"
            });
            return;
        }
        if (!confirm(`Are you sure you want to disconnect ${lead.companyName} from its parent customer?`)) {
            return;
        }
        setIsSavingParent(true);
        try {
            await updateLeadDetails(lead.id, lead, { parentLeadId: "" });
            toast({
                title: "Parent Customer Disconnected",
                description: `Successfully removed parent relationship.`,
            });
            onLocationsUpdated();
        } catch (error: any) {
            toast({
                title: "Error Unlinking Parent",
                description: error.message,
                variant: "destructive"
            });
        } finally {
            setIsSavingParent(false);
        }
    };

    const handleUnlinkChild = async (child: Lead) => {
        if (!canManageMultiSite) {
            toast({
                title: "Permission Denied",
                description: "Disconnecting multi-site locations requires Customer Success, Account Manager, Sales Manager, or Admin permissions.",
                variant: "destructive"
            });
            return;
        }
        if (!confirm(`Are you sure you want to disconnect ${child.companyName} from ${lead.companyName}?`)) {
            return;
        }
        setUnlinkingChildId(child.id);
        try {
            await updateLeadDetails(child.id, child, { parentLeadId: "" });
            toast({
                title: "Child Customer Disconnected",
                description: `Successfully disconnected ${child.companyName} from ${lead.companyName}.`,
            });
            onLocationsUpdated();
        } catch (error: any) {
            toast({
                title: "Error Disconnecting Child",
                description: error.message,
                variant: "destructive"
            });
        } finally {
            setUnlinkingChildId(null);
        }
    };

    const handleAddLocation = async () => {
        if (isFranchisee) return;
        if (!street || !city || !state || !zip) {
            toast({ title: "Validation Error", description: "Please fill in all address fields.", variant: "destructive" });
            return;
        }

        const targetParentId = lead.parentLeadId || lead.id;
        const targetParentLead = parentLead || lead;

        if (!targetParentId) {
            toast({ title: "Error", description: "No parent customer found to link child lead.", variant: "destructive" });
            return;
        }

        setIsCreating(true);
        try {
            const newAddress: Address = {
                ...(address1.trim() ? { address1: address1.trim() } : {}),
                street,
                city,
                state,
                zip,
                country: "Australia",
                lat,
                lng
            };

            const localManager: Contact = {
                id: crypto.randomUUID(),
                name: managerName.trim(),
                email: managerEmail.trim(),
                phone: managerPhone.trim(),
                title: managerTitle.trim() || "Local Site Contact"
            };

            const finalCompanyName = customSiteName.trim() || `${targetParentLead.companyName} - ${city.trim()}`;

            // Create child lead with franchisee mapping under the resolved parent lead ID
            const childLeadId = await createChildSiteLead(
                targetParentId,
                finalCompanyName,
                newAddress,
                localManager,
                contacts, // pass all parent contacts so they are copied to child
                notes,
                userProfile?.displayName || userProfile?.email || 'User',
                companyEmail.trim(),
                companyPhone.trim(),
                { name: selectedFranchiseeName, internalId: selectedFranchiseeId }
            );

            // Update parent lead with the new location
            const currentLocations = targetParentLead.multiSiteLocations || [];
            await updateLeadDetails(targetParentId, targetParentLead, {
                multiSiteLocations: [...currentLocations, newAddress]
            });

            toast({
                title: "Child Lead Created",
                description: `Successfully created child lead "${finalCompanyName}" for ${city} and assigned to respective franchisee.`,
            });

            // Reset form
            setCustomSiteName("");
            setCompanyEmail("");
            setCompanyPhone("");
            setNotes("");
            setAddress1("");
            setStreet("");
            setCity("");
            setState("");
            setZip("");
            setLat(undefined);
            setLng(undefined);
            setManagerName("");
            setManagerTitle("");
            setManagerEmail("");
            setManagerPhone("");
            
            setIsOpen(false);
            onLocationsUpdated();

        } catch (error: any) {
            toast({
                title: "Error",
                description: "Failed to create child lead: " + error.message,
                variant: "destructive"
            });
        } finally {
            setIsCreating(false);
        }
    };

    return (
        <Card className="h-full flex flex-col">
            <CardHeader className="flex flex-wrap items-center justify-between pb-3 gap-4">
                <div>
                    <CardTitle className="flex items-center gap-2 text-xl font-bold">
                        <Building className="w-6 h-6 text-muted-foreground" />
                        Multi-Site Locations
                    </CardTitle>
                    <CardDescription>Manage child sites and generate local leads.</CardDescription>
                </div>
                <div className="flex flex-wrap items-center gap-2">
                    {canManageMultiSite && (
                        <Button
                            variant="outline"
                            size="sm"
                            className="bg-purple-50 text-purple-800 border-purple-200 hover:bg-purple-100 font-semibold"
                            onClick={() => setIsDiscoverOpen(true)}
                        >
                            <Sparkles className="mr-1.5 h-4 w-4 text-purple-600" /> Discover Branches via Website
                        </Button>
                    )}
                    {!lead.parentLeadId && canManageMultiSite && (
                        <>
                            <Dialog open={isLinkParentOpen} onOpenChange={setIsLinkParentOpen}>
                                <DialogTrigger asChild>
                                    <Button variant="outline" size="sm">
                                        <Link2 className="mr-2 h-4 w-4" /> Link Parent
                                    </Button>
                                </DialogTrigger>
                                <DialogContent className="max-w-md">
                                    <DialogHeader>
                                        <DialogTitle>Link Parent Customer</DialogTitle>
                                        <DialogDescription>
                                            Connect {lead.companyName} as a child location of an existing customer/lead.
                                        </DialogDescription>
                                    </DialogHeader>
                                    
                                    <div className="space-y-4 py-4">
                                        <div className="relative">
                                            <Search className="absolute left-2.5 top-2.5 h-4 w-4 text-muted-foreground" />
                                            <Input
                                                type="search"
                                                placeholder="Search by company name..."
                                                className="pl-9"
                                                value={parentSearchQuery}
                                                onChange={e => setParentSearchQuery(e.target.value)}
                                            />
                                        </div>
                                        
                                        <div className="max-h-60 overflow-y-auto space-y-2">
                                            {isSearchingParent && (
                                                <div className="flex justify-center py-4">
                                                    <Loader2 className="h-6 w-6 animate-spin text-muted-foreground" />
                                                </div>
                                            )}
                                            {!isSearchingParent && parentSearchQuery.trim().length >= 2 && parentSearchResults.length === 0 && (
                                                <p className="text-sm text-center text-muted-foreground py-4">No customers found.</p>
                                            )}
                                            {!isSearchingParent && parentSearchQuery.trim().length < 2 && (
                                                <p className="text-xs text-center text-muted-foreground py-4">Type at least 2 characters to search...</p>
                                            )}
                                            {!isSearchingParent && parentSearchResults.map(result => (
                                                <div
                                                    key={result.id}
                                                    className="flex items-center justify-between p-3 border rounded-md hover:bg-muted/50 transition-colors"
                                                >
                                                    <div className="flex-1 min-w-0 mr-2">
                                                        <p className="text-sm font-semibold truncate">{result.title}</p>
                                                        <p className="text-xs text-muted-foreground truncate">{result.description}</p>
                                                    </div>
                                                    <Button
                                                        size="sm"
                                                        variant="secondary"
                                                        disabled={isSavingParent}
                                                        onClick={() => handleLinkParent(result.id, result.title)}
                                                    >
                                                        Connect
                                                    </Button>
                                                </div>
                                            ))}
                                        </div>
                                    </div>
                                </DialogContent>
                            </Dialog>

                            <Dialog open={isLinkChildOpen} onOpenChange={setIsLinkChildOpen}>
                                <DialogTrigger asChild>
                                    <Button variant="outline" size="sm">
                                        <Link2 className="mr-2 h-4 w-4" /> Link Child
                                    </Button>
                                </DialogTrigger>
                                <DialogContent className="max-w-md">
                                    <DialogHeader>
                                        <DialogTitle>Link Child Customer</DialogTitle>
                                        <DialogDescription>
                                            Connect an existing customer/lead as a child location of {lead.companyName}.
                                        </DialogDescription>
                                    </DialogHeader>
                                    
                                    <div className="space-y-4 py-4">
                                        <div className="relative">
                                            <Search className="absolute left-2.5 top-2.5 h-4 w-4 text-muted-foreground" />
                                            <Input
                                                type="search"
                                                placeholder="Search by company name..."
                                                className="pl-9"
                                                value={childSearchQuery}
                                                onChange={e => setChildSearchQuery(e.target.value)}
                                            />
                                        </div>
                                        
                                        <div className="max-h-60 overflow-y-auto space-y-2">
                                            {isSearchingChild && (
                                                <div className="flex justify-center py-4">
                                                    <Loader2 className="h-6 w-6 animate-spin text-muted-foreground" />
                                                </div>
                                            )}
                                            {!isSearchingChild && childSearchQuery.trim().length >= 2 && childSearchResults.length === 0 && (
                                                <p className="text-sm text-center text-muted-foreground py-4">No customers found.</p>
                                            )}
                                            {!isSearchingChild && childSearchQuery.trim().length < 2 && (
                                                <p className="text-xs text-center text-muted-foreground py-4">Type at least 2 characters to search...</p>
                                            )}
                                            {!isSearchingChild && childSearchResults.map(result => {
                                                const isSelected = selectedChildIds.includes(result.id);
                                                return (
                                                    <div
                                                        key={result.id}
                                                        className="flex items-center justify-between p-3 border rounded-md hover:bg-muted/50 transition-colors cursor-pointer"
                                                        onClick={() => {
                                                            if (isSelected) {
                                                                setSelectedChildIds(prev => prev.filter(id => id !== result.id));
                                                            } else {
                                                                setSelectedChildIds(prev => [...prev, result.id]);
                                                            }
                                                        }}
                                                    >
                                                        <div className="flex items-center gap-3 min-w-0 flex-1 mr-2">
                                                            <Checkbox
                                                                checked={isSelected}
                                                                onCheckedChange={() => {
                                                                    // Handled by row onClick
                                                                }}
                                                            />
                                                            <div className="min-w-0 flex-1">
                                                                <p className="text-sm font-semibold truncate">{result.title}</p>
                                                                <p className="text-xs text-muted-foreground truncate">{result.description}</p>
                                                            </div>
                                                        </div>
                                                    </div>
                                                );
                                            })}
                                        </div>
                                    </div>
                                    <div className="flex justify-end gap-2 pt-4 border-t">
                                        <Button
                                            variant="outline"
                                            onClick={() => {
                                                setIsLinkChildOpen(false);
                                                setSelectedChildIds([]);
                                            }}
                                        >
                                            Cancel
                                        </Button>
                                        <Button
                                            disabled={selectedChildIds.length === 0 || isSavingChild}
                                            onClick={handleLinkMultipleChildren}
                                        >
                                            {isSavingChild && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
                                            Link Selected ({selectedChildIds.length})
                                        </Button>
                                    </div>
                                </DialogContent>
                            </Dialog>
                        </>
                    )}
                    <Dialog open={isOpen} onOpenChange={setIsOpen}>
                        {!lead.parentLeadId && canManageMultiSite && (
                            <DialogTrigger asChild>
                                <Button variant="outline" size="sm">
                                    <PlusCircle className="mr-2 h-4 w-4" /> Add Location
                                </Button>
                            </DialogTrigger>
                        )}
                        <DialogContent className="max-w-md max-h-[90vh] overflow-y-auto">
                            <DialogHeader>
                                <DialogTitle className="flex items-center gap-2">
                                    <Building className="h-5 w-5 text-primary" />
                                    Add Multi-Site Location
                                </DialogTitle>
                                <DialogDescription>
                                    Generate a child lead for this location, assign it to the local franchisee, and copy parent contacts.
                                </DialogDescription>
                            </DialogHeader>

                            {/* Parent Customer Connection Notice */}
                            <div className="p-3 bg-amber-50/80 border border-amber-200 dark:bg-amber-950/20 dark:border-amber-900/50 rounded-lg text-xs text-amber-900 dark:text-amber-200 flex items-start gap-2.5">
                                <Building className="h-4 w-4 text-amber-600 dark:text-amber-400 mt-0.5 shrink-0" />
                                <div>
                                    <p className="font-semibold text-amber-950 dark:text-amber-100">
                                        Parent Customer: {(parentLead || lead).companyName}
                                    </p>
                                    <p className="text-amber-800 dark:text-amber-300 mt-0.5">
                                        This multi-site location will automatically be linked under <strong>{(parentLead || lead).companyName}</strong> as its parent customer.
                                    </p>
                                </div>
                            </div>
                            
                            <div className="space-y-4 py-2 text-sm">
                                <div className="space-y-1.5">
                                    <Label htmlFor="custom-site-name" className="text-xs font-semibold">
                                        Child Site / Company Name Created *
                                    </Label>
                                    <Input
                                        id="custom-site-name"
                                        placeholder={`e.g. ${(parentLead || lead).companyName} - ${city || 'Suburb'}`}
                                        value={customSiteName}
                                        onChange={(e) => setCustomSiteName(e.target.value)}
                                    />
                                    <p className="text-[11px] text-muted-foreground">
                                        Company Name Created: <strong className="text-foreground">{customSiteName.trim() || `${(parentLead || lead).companyName} - ${city.trim() || '[Suburb]'}`}</strong>
                                    </p>
                                </div>

                                <div className="space-y-2 border-t pt-3">
                                    <h4 className="font-semibold flex items-center gap-2 text-xs uppercase tracking-wider text-muted-foreground">
                                        <Building className="w-4 h-4 text-primary" /> Company Contact Info (Optional)
                                    </h4>
                                    <div className="grid grid-cols-2 gap-2">
                                        <Input placeholder="Company Email (optional)" type="email" value={companyEmail} onChange={e => setCompanyEmail(e.target.value)} />
                                        <Input placeholder="Company Phone (optional)" value={companyPhone} onChange={e => setCompanyPhone(e.target.value)} />
                                    </div>
                                </div>

                                <div className="space-y-2 border-t pt-3">
                                    <h4 className="font-semibold flex items-center gap-2 text-xs uppercase tracking-wider text-muted-foreground">
                                        <MapPin className="w-4 h-4 text-primary" /> Site Address *
                                    </h4>
                                    <div className="grid grid-cols-1 gap-2">
                                        <GoogleAddressInput
                                            label=""
                                            placeholder="Street Address *"
                                            value={street}
                                            onChange={(val) => setStreet(val)}
                                            onAddressSelect={(parsedAddress) => {
                                                const streetVal = parsedAddress.street || parsedAddress.address1 || "";
                                                const cityVal = parsedAddress.city || "";
                                                setStreet(streetVal);
                                                if (parsedAddress.address1 && parsedAddress.address1 !== streetVal) {
                                                    setAddress1(parsedAddress.address1);
                                                }
                                                setCity(cityVal);
                                                setState(parsedAddress.state || "");
                                                setZip(parsedAddress.zip || "");
                                                setLat(parsedAddress.lat);
                                                setLng(parsedAddress.lng);
                                                if (cityVal && !customSiteName) {
                                                    setCustomSiteName(`${(parentLead || lead).companyName} - ${cityVal}`);
                                                }
                                            }}
                                            showSelectedBadge={false}
                                        />
                                        <Input
                                            placeholder="Level / Suite (optional)"
                                            value={address1}
                                            onChange={e => setAddress1(e.target.value)}
                                        />
                                        <div className="grid grid-cols-2 gap-2">
                                            <Input placeholder="Suburb / City *" value={city} onChange={e => {
                                                const cityVal = e.target.value;
                                                setCity(cityVal);
                                                if (cityVal && !customSiteName) {
                                                    setCustomSiteName(`${(parentLead || lead).companyName} - ${cityVal}`);
                                                }
                                            }} />
                                            <Input placeholder="State *" value={state} onChange={e => setState(e.target.value)} />
                                        </div>
                                        <Input placeholder="Postcode *" value={zip} onChange={e => setZip(e.target.value)} />

                                         {/* Servicing Franchisee Section */}
                                         <div className="p-3 border rounded-lg bg-emerald-50/70 dark:bg-emerald-950/20 border-emerald-200 dark:border-emerald-900 space-y-2 mt-2">
                                             <div className="flex items-center justify-between gap-2 flex-wrap">
                                                 <div className="flex items-center gap-2 text-xs font-semibold text-emerald-950 dark:text-emerald-100">
                                                     <Store className="w-4 h-4 text-emerald-600 dark:text-emerald-400 shrink-0" />
                                                     <span>
                                                         Assigned Franchisee: <strong className="text-emerald-900 dark:text-emerald-200 font-bold">{selectedFranchiseeName}</strong>
                                                     </span>
                                                 </div>
                                                 {canChangeFranchisee(lead, userProfile, isSuperAdmin) ? (
                                                      <Button
                                                          type="button"
                                                          variant="outline"
                                                          size="sm"
                                                          className="h-7 text-[11px] px-2 bg-white dark:bg-slate-900 text-emerald-800 dark:text-emerald-300 border-emerald-300 hover:bg-emerald-100 font-medium"
                                                          onClick={() => setShowOverrideFranchisee(!showOverrideFranchisee)}
                                                      >
                                                          {showOverrideFranchisee ? "Use Automatic Allocation" : "Change / Override Franchisee"}
                                                      </Button>
                                                  ) : (
                                                      <span className="text-[11px] text-emerald-700/80 dark:text-emerald-400/80 italic">
                                                          (Only admins can change franchisee for signed customers)
                                                      </span>
                                                  )}
                                             </div>

                                             {franchiseeMatchReason && !showOverrideFranchisee && (
                                                 <p className="text-[11px] text-emerald-800 dark:text-emerald-300">
                                                     {franchiseeMatchReason}
                                                 </p>
                                             )}

                                             {showOverrideFranchisee && (
                                                 <div className="pt-2 border-t border-emerald-200 dark:border-emerald-900 space-y-1.5">
                                                     <Label className="text-xs font-semibold text-emerald-950 dark:text-emerald-100">
                                                         Select Franchisee Override
                                                     </Label>
                                                     <Select
                                                         value={selectedFranchiseeId}
                                                         onValueChange={(val) => {
                                                             setSelectedFranchiseeId(val);
                                                             const found = allFranchiseesList.find(f => (f.internalId || f.id) === val);
                                                             setSelectedFranchiseeName(found?.name || 'MailPlus Pty Ltd');
                                                         }}
                                                     >
                                                         <SelectTrigger className="w-full h-8 text-xs bg-white dark:bg-slate-900 border-emerald-300">
                                                             <SelectValue placeholder="Select Franchisee" />
                                                         </SelectTrigger>
                                                         <SelectContent className="max-h-60 overflow-y-auto">
                                                             {[...allFranchiseesList]
                                                                 .sort((a, b) => (a.name || '').localeCompare(b.name || ''))
                                                                 .map(f => (
                                                                     <SelectItem key={f.internalId || f.id} value={f.internalId || f.id || '435'}>
                                                                         {f.name}
                                                                     </SelectItem>
                                                                 ))}
                                                         </SelectContent>
                                                     </Select>
                                                 </div>
                                             )}
                                         </div>
                                    </div>
                                </div>
                                
                                <div className="space-y-2 pt-3 border-t">
                                    <h4 className="font-semibold flex items-center gap-2 text-xs uppercase tracking-wider text-muted-foreground">
                                        <Users className="w-4 h-4 text-primary" /> Local Site Contact Details (Optional)
                                    </h4>
                                    <div className="grid grid-cols-1 gap-2">
                                        <Input placeholder="Contact Name (optional)" value={managerName} onChange={e => setManagerName(e.target.value)} />
                                        <Input placeholder="Job Title (optional)" value={managerTitle} onChange={e => setManagerTitle(e.target.value)} />
                                        <div className="grid grid-cols-2 gap-2">
                                            <Input placeholder="Email (optional)" type="email" value={managerEmail} onChange={e => setManagerEmail(e.target.value)} />
                                            <Input placeholder="Phone (optional)" value={managerPhone} onChange={e => setManagerPhone(e.target.value)} />
                                        </div>
                                    </div>
                                </div>

                                <div className="space-y-1.5 pt-3 border-t">
                                    <Label htmlFor="location-notes" className="flex items-center gap-1 text-xs font-semibold">
                                        <FileText className="h-3.5 w-3.5" /> Notes / Special Instructions (Optional)
                                    </Label>
                                    <Textarea
                                        id="location-notes"
                                        placeholder="Add notes or specific requirements for this site location..."
                                        value={notes}
                                        onChange={(e) => setNotes(e.target.value)}
                                        rows={3}
                                        className="text-xs resize-none"
                                    />
                                </div>
                            </div>
                            
                            <div className="flex justify-end gap-2 border-t pt-3">
                                <Button variant="outline" onClick={() => setIsOpen(false)}>Cancel</Button>
                                <Button onClick={handleAddLocation} disabled={isCreating}>
                                    {isCreating ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : null}
                                    Create Child Lead
                                </Button>
                            </div>
                        </DialogContent>
                    </Dialog>
                </div>
            </CardHeader>
            <CardContent>
                {loadingRelated ? (
                    <div className="flex items-center justify-center py-6">
                        <Loader2 className="h-6 w-6 animate-spin text-muted-foreground" />
                    </div>
                ) : (
                    <div className="space-y-4">
                        {/* Parent Lead Link */}
                        {lead.parentLeadId && parentLead && (
                            <div className="flex flex-col gap-3 p-4 border border-amber-200 dark:border-amber-900/50 rounded-md bg-amber-50/30 dark:bg-amber-950/10">
                                <div className="flex items-start gap-3">
                                    <Building className="w-5 h-5 text-amber-600 dark:text-amber-500 mt-0.5 shrink-0" />
                                    <div className="min-w-0 flex-1">
                                        <div className="flex flex-wrap items-center gap-2">
                                            <p className="text-sm font-semibold text-foreground leading-tight">{parentLead.companyName}</p>
                                            <Badge variant="secondary" className="text-[10px] py-0 px-1.5 h-4 bg-amber-100 text-amber-800 hover:bg-amber-100 border-amber-200 shrink-0">
                                                Parent Lead
                                            </Badge>
                                        </div>
                                        <p className="text-xs text-muted-foreground mt-1">
                                            {parentLead.address?.street ? `${parentLead.address.street}, ` : ""}
                                            {parentLead.address?.city || ""}, {parentLead.address?.state || ""} {parentLead.address?.zip || ""}
                                        </p>
                                        <p className="text-[11px] text-muted-foreground mt-1">
                                            Franchisee: <span className="font-medium text-foreground">{parentLead.franchisee || "Unassigned"}</span>
                                        </p>
                                    </div>
                                </div>
                                <div className="flex items-center justify-end gap-2 pt-2 border-t border-amber-100 dark:border-amber-900/20">
                                    {canManageMultiSite && (
                                        <Button variant="outline" size="sm" className="h-8 text-xs bg-white text-amber-800 border-amber-200 hover:bg-amber-50" onClick={() => setIsOpen(true)}>
                                            <PlusCircle className="mr-1.5 h-3.5 w-3.5" />
                                            Add Child Location
                                        </Button>
                                    )}
                                    <Button variant="outline" size="sm" className="h-8 text-xs bg-white" asChild>
                                        <a href={parentLead.customerStatus || (parentLead as any).isFromCompaniesCollection ? `/companies/${parentLead.id}` : `/leads/${parentLead.id}`}>
                                            View Parent
                                            <ArrowRight className="ml-1 h-3.5 w-3.5" />
                                        </a>
                                    </Button>
                                    {canManageMultiSite && (
                                        <Button
                                            variant="ghost"
                                            size="sm"
                                            className="h-8 px-2 text-destructive hover:bg-destructive/10 hover:text-destructive"
                                            onClick={handleUnlinkParent}
                                            disabled={isSavingParent}
                                            title="Disconnect Parent Customer"
                                        >
                                            {isSavingParent ? (
                                                <Loader2 className="h-3.5 w-3.5 animate-spin" />
                                            ) : (
                                                <Link2Off className="h-4 w-4" />
                                            )}
                                        </Button>
                                    )}
                                </div>
                            </div>
                        )}

                        {/* List of child/sibling locations */}
                        {childLeads.length === 0 && !lead.parentLeadId ? (
                            <p className="text-sm text-muted-foreground italic">No multi-site locations added yet.</p>
                        ) : (
                            <div className="space-y-3">
                                <div className="overflow-x-auto rounded-lg border bg-card">
                                    <Table>
                                        <TableHeader>
                                            <TableRow className="bg-muted/50 hover:bg-muted/50">
                                                 <TableHead className="font-semibold text-foreground">Site Name</TableHead>
                                                 <TableHead className="font-semibold text-foreground">Address</TableHead>
                                                 <TableHead className="font-semibold text-foreground">Franchisee</TableHead>
                                                 <TableHead className="font-semibold text-foreground">Service &amp; Latest Invoice</TableHead>
                                                 <TableHead className="font-semibold text-foreground w-[120px]">Status</TableHead>
                                                 <TableHead className="w-[80px] text-right font-semibold text-foreground">Action</TableHead>
                                             </TableRow>
                                         </TableHeader>
                                         <TableBody>
                                             {/* If we are on a child lead, display its own current status in the list too */}
                                             {lead.parentLeadId && (
                                                 <TableRow className="bg-primary/5 hover:bg-primary/10">
                                                     <TableCell className="font-semibold flex items-center gap-2">
                                                         <MapPin className="w-4 h-4 text-primary shrink-0" />
                                                         <span>{lead.companyName}</span>
                                                         <Badge className="text-[10px] py-0 px-1.5 h-4 shrink-0 bg-primary text-primary-foreground">
                                                             Current Site
                                                         </Badge>
                                                     </TableCell>
                                                     <TableCell className="text-xs text-muted-foreground">
                                                         {(() => {
                                                             const addrObj = lead.address || (lead as any);
                                                             const parts = [
                                                                 (lead as any).address1 || addrObj?.address1,
                                                                 (lead as any).street || addrObj?.street,
                                                                 addrObj?.city || (lead as any).city,
                                                                 addrObj?.state || (lead as any).state,
                                                                 addrObj?.zip || (lead as any).zip
                                                             ].filter(Boolean);
                                                             return parts.length > 0 ? parts.join(', ') : '-';
                                                         })()}
                                                     </TableCell>
                                                     <TableCell className="text-xs font-medium">
                                                         {lead.franchisee || "Unassigned"}
                                                     </TableCell>
                                                     <TableCell className="text-xs">
                                                         {(() => {
                                                             const isSigned = lead.customerStatus === 'Signed Customer' || (lead as any).status === 'Signed' || lead.status === 'Won';
                                                             const inv = invoicesMap[lead.id];
                                                             const firstItem = inv?.items?.[0] as any;
                                                             const serviceName = firstItem?.description || firstItem?.item || firstItem?.name || inv?.invoiceType || lead.leadType || (isSigned ? 'MailPlus Logistics' : '-');
                                                             return (
                                                                 <div className="flex flex-col gap-1">
                                                                     <span className="text-xs font-semibold text-slate-800">{serviceName}</span>
                                                                     {isSigned && (
                                                                         inv ? (
                                                                             <Button
                                                                                 variant="outline"
                                                                                 size="sm"
                                                                                 onClick={() => {
                                                                                     setSelectedInvoice(inv);
                                                                                     setSelectedInvoiceCompany(lead.companyName);
                                                                                     setIsInvoiceDialogOpen(true);
                                                                                 }}
                                                                                 className="h-6 px-2 text-[10px] bg-emerald-50 text-emerald-800 border-emerald-300 hover:bg-emerald-100 font-semibold gap-1 w-max"
                                                                             >
                                                                                 <Receipt className="h-3 w-3 text-emerald-600" />
                                                                                 Invoice ${inv.invoiceTotal} ({inv.invoiceDate ? new Date(inv.invoiceDate).toLocaleDateString() : 'Paid'})
                                                                             </Button>
                                                                         ) : (
                                                                             <span className="text-[10px] text-muted-foreground italic">No invoice on file</span>
                                                                         )
                                                                     )}
                                                                 </div>
                                                             );
                                                         })()}
                                                     </TableCell>
                                                     <TableCell>
                                                         <LeadStatusBadge status={lead.customerStatus?.toLowerCase().includes('hot') ? 'Hot Lead' : (lead.status as any)} />
                                                     </TableCell>
                                                     <TableCell className="text-right">
                                                         <Button variant="ghost" size="icon" className="h-8 w-8 text-primary hover:bg-primary/10" disabled>
                                                             <ArrowRight className="h-4 w-4" />
                                                         </Button>
                                                     </TableCell>
                                                 </TableRow>
                                             )}

                                             {childLeads.map((child) => (
                                                 <TableRow key={child.id} className="hover:bg-muted/40 transition-colors">
                                                     <TableCell className="font-semibold text-sm">
                                                         {child.companyName}
                                                     </TableCell>
                                                     <TableCell className="text-xs text-muted-foreground">
                                                         {(() => {
                                                             const addrObj = child.address || (child as any);
                                                             const parts = [
                                                                 (child as any).address1 || addrObj?.address1,
                                                                 (child as any).street || addrObj?.street,
                                                                 addrObj?.city || (child as any).city,
                                                                 addrObj?.state || (child as any).state,
                                                                 addrObj?.zip || (child as any).zip
                                                             ].filter(Boolean);
                                                             return parts.length > 0 ? parts.join(', ') : '-';
                                                         })()}
                                                     </TableCell>
                                                     <TableCell className="text-xs">
                                                         {child.franchisee || "Unassigned"}
                                                     </TableCell>
                                                     <TableCell className="text-xs">
                                                         {(() => {
                                                             const isSigned = child.customerStatus === 'Signed Customer' || (child as any).status === 'Signed' || child.status === 'Won';
                                                             const inv = invoicesMap[child.id];
                                                             const firstItem = inv?.items?.[0] as any;
                                                             const serviceName = firstItem?.description || firstItem?.item || firstItem?.name || inv?.invoiceType || child.leadType || (isSigned ? 'MailPlus Logistics' : '-');
                                                             return (
                                                                 <div className="flex flex-col gap-1">
                                                                     <span className="text-xs font-semibold text-slate-800">{serviceName}</span>
                                                                     {isSigned && (
                                                                         inv ? (
                                                                             <Button
                                                                                 variant="outline"
                                                                                 size="sm"
                                                                                 onClick={() => {
                                                                                     setSelectedInvoice(inv);
                                                                                     setSelectedInvoiceCompany(child.companyName);
                                                                                     setIsInvoiceDialogOpen(true);
                                                                                 }}
                                                                                 className="h-6 px-2 text-[10px] bg-emerald-50 text-emerald-800 border-emerald-300 hover:bg-emerald-100 font-semibold gap-1 w-max"
                                                                             >
                                                                                 <Receipt className="h-3 w-3 text-emerald-600" />
                                                                                 Invoice ${inv.invoiceTotal} ({inv.invoiceDate ? new Date(inv.invoiceDate).toLocaleDateString() : 'Paid'})
                                                                             </Button>
                                                                         ) : (
                                                                             <span className="text-[10px] text-muted-foreground italic">No invoice on file</span>
                                                                         )
                                                                     )}
                                                                 </div>
                                                             );
                                                         })()}
                                                     </TableCell>
                                                     <TableCell>
                                                         <LeadStatusBadge status={child.customerStatus?.toLowerCase().includes('hot') ? 'Hot Lead' : (child.status as any)} />
                                                     </TableCell>
                                                     <TableCell className="text-right flex items-center justify-end gap-1">
                                                         {canManageMultiSite && (
                                                             <Button
                                                                 variant="ghost"
                                                                 size="icon"
                                                                 className="h-8 w-8 text-destructive hover:bg-destructive/10 hover:text-destructive"
                                                                 onClick={() => handleUnlinkChild(child)}
                                                                 disabled={unlinkingChildId === child.id}
                                                                 title="Disconnect Child Location"
                                                             >
                                                                 {unlinkingChildId === child.id ? (
                                                                     <Loader2 className="h-4 w-4 animate-spin" />
                                                                 ) : (
                                                                     <Link2Off className="h-4 w-4" />
                                                                 )}
                                                             </Button>
                                                         )}
                                                         <Button variant="ghost" size="icon" className="h-8 w-8 hover:bg-muted" asChild>
                                                             <a href={child.customerStatus || (child as any).isFromCompaniesCollection ? `/companies/${child.id}` : `/leads/${child.id}`}>
                                                                 <ArrowRight className="h-4 w-4" />
                                                             </a>
                                                         </Button>
                                                     </TableCell>
                                                 </TableRow>
                                             ))}
                                         </TableBody>
                                     </Table>
                                 </div>
                             </div>
                         )}
                     </div>
                 )}
             </CardContent>
             <InvoiceDetailsDialog
                 isOpen={isInvoiceDialogOpen}
                 onOpenChange={setIsInvoiceDialogOpen}
                 invoice={selectedInvoice}
                 companyId={parentLead?.id || lead?.id}
                 companyName={selectedInvoiceCompany}
                 companyAbn={parentLead?.abn || lead?.abn}
                 maapBankAcctNo={
                     parentLead?.maapBankAcctNo ||
                     (parentLead as any)?.maap_bank_acct_no ||
                     lead?.maapBankAcctNo ||
                     (lead as any)?.maap_bank_acct_no
                 }
             />
             <DiscoverMultiSitesDialog
                 isOpen={isDiscoverOpen}
                 onOpenChange={setIsDiscoverOpen}
                 parentCompany={parentLead || lead}
                 onLocationsUpdated={onLocationsUpdated}
             />
         </Card>
     );
}
