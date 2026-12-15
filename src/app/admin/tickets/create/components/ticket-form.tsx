"use client";

import { useState, useEffect, useMemo } from "react";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { TicketFormSchema, TicketFormValues } from "@/lib/ticket-schema";
import { useRouter, useSearchParams } from "next/navigation";
import {
  Form,
  FormControl,
  FormField,
  FormItem,
  FormLabel,
  FormMessage,
} from "@/components/ui/form";
import { Input } from "@/components/ui/input";
import { Checkbox } from "@/components/ui/checkbox";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { MultiSelectCombobox } from "@/components/ui/multi-select-combobox";
import { SearchableSelect } from "@/components/ui/searchable-select";
import {
  Loader2,
  UploadCloud,
  File,
  X,
  CheckCircle2,
  Clock,
  Activity,
  Search,
  Building2,
  MapPin,
  ExternalLink,
  ShieldAlert,
  User,
  Mail,
  Users,
  Truck,
  PackageSearch,
} from "lucide-react";
import { storage } from "@/lib/firebase";
import { ref, uploadBytes, getDownloadURL } from "firebase/storage";
import { getAllUsers } from "@/services/firebase";
import { toast } from "sonner";
import { useAuth } from "@/hooks/use-auth";
import { cn } from "@/lib/utils";

const ENQUIRY_TYPE_OPTIONS = [
  "Alternate Delivery Point / Post Office",
  "ATL image requested",
  "Check Address",
  "Damaged Item",
  "Dangerous Goods",
  "Delayed Item",
  "Delivered to Incorrect Address",
  "Dispute of Delivery",
  "Duplicate Shipment / Duplicate Label",
  "ETA Requested",
  "General Enquiry",
  "Lost In Transit",
  "Missorted",
  "Not Dispatched",
  "Other",
  "Packaging Issue",
  "POD Request",
  "Returned to Sender",
  "Unable to Deliver",
  "Unserviced / Remote Area",
].map((opt) => ({ value: opt, label: opt }));

const PRIORITY_OPTIONS: Array<{
  value: "Standard" | "High" | "Urgent";
  label: string;
}> = [
  { value: "Standard", label: "Standard" },
  { value: "High", label: "High" },
  { value: "Urgent", label: "Urgent" },
];

const RAISED_BY_OPTIONS: Array<{
  value: "Receiver" | "Customer" | "Delivery Carriers" | "Other";
  label: string;
}> = [
  { value: "Receiver", label: "Receiver" },
  { value: "Customer", label: "Customer" },
  { value: "Delivery Carriers", label: "Carrier" },
  { value: "Other", label: "Other" },
];

export function TicketForm() {
  const { userProfile } = useAuth();
  const router = useRouter();
  const searchParams = useSearchParams();
  const initialIdentifier = searchParams.get("identifier") || "";

  const [isLookingUp, setIsLookingUp] = useState(false);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [uploadingFiles, setUploadingFiles] = useState(false);
  const [csUsers, setCsUsers] = useState<any[]>([]);
  const [companyId, setCompanyId] = useState<string>("");
  const [openTickets, setOpenTickets] = useState<any[]>([]);
  const [companyContacts, setCompanyContacts] = useState<any[]>([]);
  const [generatedTicketId] = useState(() => {
    if (typeof crypto !== "undefined" && crypto.randomUUID) {
      return crypto.randomUUID();
    }
    return Math.random().toString(36).substring(2, 15);
  });

  useEffect(() => {
    async function loadUsers() {
      try {
        const users = await getAllUsers();
        const cs = users.filter((u) => {
          const hasCsInAssigned = u.assignedRoles?.some(
            (r: string) =>
              r.toLowerCase() === "customer service" ||
              r.toLowerCase() === "customer success"
          );
          const isCsDefault =
            u.defaultRole?.toLowerCase() === "customer service" ||
            u.defaultRole?.toLowerCase() === "customer success";
          const isCsRole =
            u.role?.toLowerCase() === "customer service" ||
            u.role?.toLowerCase() === "customer success";
          return hasCsInAssigned || isCsDefault || isCsRole;
        });
        setCsUsers(cs);
      } catch (err) {
        console.error("Failed to load customer service users:", err);
      }
    }
    loadUsers();
  }, []);

  const form = useForm<TicketFormValues>({
    resolver: zodResolver(TicketFormSchema),
    defaultValues: {
      trackingIdentifier: initialIdentifier,
      issueCategory: [],
      enquirerName: "",
      enquirerPhone: "",
      enquirerEmail: "",
      notes: "",
      attachments: [],
      customerContactName: "",
      customerCompany: "",
      customerAccountNumber: "",
      customerTier: "Standard",
      customerEmail: "",
      customerPhone: "",
      receiverName: "",
      receiverAddress: "",
      receiverEmail: "",
      receiverPhone: "",
      trackingData: null,
      realTimeStatus: null,
      enrichedScans: [],
      enquiryType: ["Dispute of Delivery"],
      raisedBy: "Receiver",
      priority: "Standard",
      assignedUser: "",
      followUpDate: "",
      description: "",
      source: undefined,
    },
  });

  useEffect(() => {
    if (userProfile) {
      const isCustomerService =
        userProfile.role?.toLowerCase() === "customer service" ||
        userProfile.activeRole?.toLowerCase() === "customer service" ||
        userProfile.defaultRole?.toLowerCase() === "customer service" ||
        userProfile.assignedRoles?.some(
          (r: string) => r.toLowerCase() === "customer service"
        );

      if (isCustomerService) {
        form.setValue(
          "assignedUser",
          userProfile.displayName || userProfile.email || userProfile.uid
        );
      }
    }
  }, [userProfile, form]);

  const attachments = form.watch("attachments") || [];
  const trackingData = form.watch("trackingData");
  const realTimeStatus = form.watch("realTimeStatus");
  const enrichedScans = form.watch("enrichedScans") || [];
  const hasNewReceiverDetails = form.watch("hasNewReceiverDetails");
  const customerCompany = form.watch("customerCompany");
  const customerAccountNumber = form.watch("customerAccountNumber");
  const franchiseeVal = form.watch("franchisee");

  const csUserOptions = useMemo(
    () =>
      csUsers.map((u: any) => ({
        value: u.displayName || u.email,
        label: u.displayName || u.email,
        sublabel: u.displayName && u.email ? u.email : undefined,
      })),
    [csUsers]
  );

  const handleLookup = async () => {
    const identifier = form.getValues("trackingIdentifier")?.trim();
    if (!identifier) return;

    setIsLookingUp(true);
    try {
      const response = await fetch(
        `/api/packages/lookup?id=${encodeURIComponent(identifier)}`
      );
      if (response.ok) {
        const data = await response.json();

        if (data.activeTicket) {
          toast.info(
            `An active investigation ticket #${data.activeTicket.ticketNumber} is already open for this shipment. Redirecting...`
          );
          router.push(`/admin/tickets/${data.activeTicket.id}`);
          return;
        }

        form.setValue("customerName", data.customerName);
        form.setValue("franchisee", data.franchisee);
        form.setValue("operatorDetails", data.operatorDetails);
        form.setValue("scanDetails", data.scanDetails);
        form.setValue("senderDetails", data.senderDetails);
        form.setValue("receiverDetails", data.receiverDetails);
        form.setValue("trackingHistory", data.trackingHistory);
        form.setValue("currentStatus", data.currentStatus);

        if (data.customerDetails) {
          form.setValue(
            "customerContactName",
            data.customerDetails.contactName || ""
          );
          form.setValue("customerCompany", data.customerDetails.company || "");
          form.setValue(
            "customerAccountNumber",
            data.customerDetails.accountNumber || ""
          );
          form.setValue(
            "customerTier",
            data.customerDetails.tier || "Standard"
          );
          form.setValue("customerEmail", data.customerDetails.email || "");
          form.setValue("customerPhone", data.customerDetails.phone || "");
          setCompanyId(data.customerDetails.companyId || "");
          setCompanyContacts(data.customerDetails.contacts || []);
        }
        if (data.receiverFullDetails) {
          form.setValue("receiverName", data.receiverFullDetails.name || "");
          form.setValue(
            "receiverAddress",
            data.receiverFullDetails.address || ""
          );
          form.setValue("receiverEmail", data.receiverFullDetails.email || "");
          form.setValue("receiverPhone", data.receiverFullDetails.phone || "");
        }
        if (data.trackingData) {
          form.setValue("trackingData", data.trackingData);
        }
        if (data.realTimeStatus) {
          form.setValue("realTimeStatus", data.realTimeStatus);
        }
        if (data.enrichedScans) {
          form.setValue("enrichedScans", data.enrichedScans);
        }
        if (data.packageInfo?.connoteNumber) {
          form.setValue("connoteNumber", data.packageInfo.connoteNumber);
        }
        setOpenTickets(data.openTickets || []);
        toast.success("Package details fetched successfully.");
      } else {
        toast.error("Package not found. Please enter details manually.");
        form.setValue("customerName", "");
        form.setValue("franchisee", "");
        form.setValue("operatorDetails", "");
        form.setValue("scanDetails", "");
        form.setValue("senderDetails", { name: "", address: "" });
        form.setValue("receiverDetails", { name: "", address: "" });

        form.setValue("customerContactName", "");
        form.setValue("customerCompany", "");
        form.setValue("customerAccountNumber", "");
        form.setValue("customerTier", "Standard");
        form.setValue("customerEmail", "");
        form.setValue("customerPhone", "");
        form.setValue("receiverName", "");
        form.setValue("receiverAddress", "");
        form.setValue("receiverEmail", "");
        form.setValue("receiverPhone", "");
        form.setValue("trackingData", null);
        form.setValue("realTimeStatus", null);
        form.setValue("enrichedScans", []);
        form.setValue("connoteNumber", "");
        setCompanyId("");
        setOpenTickets([]);
        setCompanyContacts([]);
      }
    } catch (error) {
      toast.error("Error fetching package details.");
    } finally {
      setIsLookingUp(false);
    }
  };

  const triggerLookup = () => {
    handleLookup().catch(console.error);
  };

  useEffect(() => {
    if (initialIdentifier) {
      triggerLookup();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [initialIdentifier]);

  const handleFileUpload = async (
    event: React.ChangeEvent<HTMLInputElement>
  ) => {
    const files = event.target.files;
    if (!files || files.length === 0) return;

    setUploadingFiles(true);
    const newAttachments = [...attachments];

    try {
      for (let i = 0; i < files.length; i++) {
        const file = files[i];
        const storageRef = ref(
          storage,
          `tickets/attachments/${generatedTicketId}/${file.name}`
        );

        await uploadBytes(storageRef, file);
        const url = await getDownloadURL(storageRef);

        newAttachments.push({
          name: file.name,
          url,
        });
      }
      form.setValue("attachments", newAttachments);
      toast.success("Files uploaded successfully.");
    } catch (error) {
      console.error("Upload error:", error);
      toast.error("Error uploading files.");
    } finally {
      setUploadingFiles(false);
      if (event.target) {
        event.target.value = "";
      }
    }
  };

  const removeAttachment = (index: number) => {
    const newAttachments = [...attachments];
    newAttachments.splice(index, 1);
    form.setValue("attachments", newAttachments);
  };

  const onSubmit = async (data: TicketFormValues) => {
    setIsSubmitting(true);
    try {
      const payload = {
        ...data,
        notes: data.description,
        companyId: companyId,
        id: generatedTicketId,
        createdBy: userProfile?.uid || null,
        createdByName: userProfile?.displayName || userProfile?.email || null,
      };

      const res = await fetch("/api/tickets", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });

      const responseData = await res.json();

      if (res.ok) {
        toast.success("Ticket created successfully!");
        router.push(
          `/admin/tickets/${responseData.ticketId || generatedTicketId}`
        );
      } else {
        toast.error(responseData.error || "Failed to create ticket.");
      }
    } catch (error) {
      toast.error("An unexpected error occurred.");
    } finally {
      setIsSubmitting(false);
    }
  };

  const combinedScans = useMemo(() => {
    const scans: any[] = [];
    if (realTimeStatus) {
      scans.push({
        scan_type: realTimeStatus.status || "Unknown Status",
        partnerLocationName:
          realTimeStatus.last_location || "Carrier Network Hub",
        formattedTime: realTimeStatus.updated_at
          ? new Date(realTimeStatus.updated_at).toLocaleString()
          : "N/A",
        operatorName: "Carrier Agent",
        isRealTimeApi: true,
        updated_at: realTimeStatus.updated_at || new Date().toISOString(),
      });
    }
    enrichedScans.forEach((s: any) => {
      scans.push({
        ...s,
        isRealTimeApi: false,
      });
    });
    scans.sort(
      (a, b) =>
        new Date(b.updated_at).getTime() - new Date(a.updated_at).getTime()
    );
    return scans;
  }, [realTimeStatus, enrichedScans]);

  return (
    <Form {...form}>
      <form onSubmit={form.handleSubmit(onSubmit)} className="space-y-6">
        {/* Top Shipment Lookup & Live Telemetry Strip */}
        <section className="rounded-2xl border border-slate-200/90 bg-white p-5 shadow-sm">
          <div className="flex flex-col lg:flex-row lg:items-end justify-between gap-5">
            <div className="w-full lg:max-w-md">
              <FormField
                control={form.control}
                name="trackingIdentifier"
                render={({ field }) => (
                  <FormItem className="space-y-1.5">
                    <FormLabel className="text-xs font-semibold text-slate-700 flex items-center gap-1.5">
                      <Search className="h-3.5 w-3.5 text-[#095c7b]" />
                      Barcode or Order Number *
                    </FormLabel>
                    <FormControl>
                      <div className="flex items-center gap-2">
                        <Input
                          placeholder="Scan or enter tracking identifier..."
                          {...field}
                          onKeyDown={(e) => {
                            if (e.key === "Enter") {
                              e.preventDefault();
                              triggerLookup();
                            }
                          }}
                          onBlur={() => {
                            field.onBlur();
                            triggerLookup();
                          }}
                          className="h-10 rounded-xl border-slate-200 bg-white text-sm font-medium tabular-nums focus-visible:ring-[#095c7b]"
                        />
                        <Button
                          type="button"
                          onClick={triggerLookup}
                          disabled={isLookingUp || !field.value}
                          className="h-10 px-5 rounded-xl bg-[#095c7b] hover:bg-[#07475f] text-white font-semibold shrink-0"
                        >
                          {isLookingUp ? (
                            <>
                              <Loader2 className="mr-2 h-4 w-4 animate-spin" />
                              Looking up
                            </>
                          ) : (
                            "Lookup"
                          )}
                        </Button>
                      </div>
                    </FormControl>
                    <FormMessage />
                  </FormItem>
                )}
              />
            </div>

            {trackingData ? (
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 flex-1 lg:max-w-2xl">
                <div className="rounded-xl border border-emerald-200 bg-emerald-50/70 px-3.5 py-2.5">
                  <div className="text-[11px] font-medium text-emerald-700">
                    Live Status
                  </div>
                  <div className="text-sm font-bold text-emerald-950 truncate mt-0.5">
                    {trackingData.currentStatus || "In Network"}
                  </div>
                </div>
                <div className="rounded-xl border border-slate-200 bg-slate-50/80 px-3.5 py-2.5">
                  <div className="text-[11px] font-medium text-slate-500">
                    Company Account
                  </div>
                  <div className="text-sm font-bold text-slate-900 truncate mt-0.5 tabular-nums">
                    {customerCompany || "Unknown"}
                    {customerAccountNumber ? ` (${customerAccountNumber})` : ""}
                  </div>
                </div>
                <div className="rounded-xl border border-slate-200 bg-slate-50/80 px-3.5 py-2.5">
                  <div className="text-[11px] font-medium text-slate-500">
                    Franchisee / Hub
                  </div>
                  <div className="text-sm font-bold text-slate-900 truncate mt-0.5">
                    {franchiseeVal || trackingData.lodgementHub || "N/A"}
                  </div>
                </div>
              </div>
            ) : (
              <div className="flex items-center gap-3 text-xs text-slate-600 bg-slate-50 border border-slate-200/80 rounded-xl px-4 py-3 lg:max-w-md">
                <PackageSearch className="h-4 w-4 text-[#095c7b] shrink-0" />
                <span>
                  Enter a barcode or order number to pull live status, lodging
                  depot, customer contacts, and scan history.
                </span>
              </div>
            )}
          </div>
        </section>

        {/* Open Tickets Warning Banner */}
        {openTickets.length > 0 && (
          <div className="rounded-2xl border border-red-200 bg-red-50 p-4 flex items-start gap-3 shadow-sm">
            <ShieldAlert className="h-5 w-5 text-red-600 mt-0.5 shrink-0" />
            <div className="space-y-1.5">
              <h4 className="text-sm font-bold text-red-900">
                Customer has {openTickets.length} other open{" "}
                {openTickets.length === 1 ? "ticket" : "tickets"}
              </h4>
              <div className="flex flex-wrap gap-2">
                {openTickets.map((t, idx) => (
                  <div
                    key={idx}
                    className="text-xs text-red-800 bg-white/80 border border-red-200 rounded-lg px-2.5 py-1 tabular-nums"
                  >
                    <span className="font-semibold">
                      {Array.isArray(t.enquiryType)
                        ? t.enquiryType.join(", ")
                        : t.enquiryType}
                    </span>
                    {" · "}
                    <span className="capitalize">{t.priority}</span>
                    {t.createdAt &&
                      ` · Opened ${new Date(t.createdAt).toLocaleDateString()}`}
                  </div>
                ))}
              </div>
            </div>
          </div>
        )}

        {/* Asymmetric 7/5 Triage Cockpit */}
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
          {/* Left Column (7 cols): Case & Enquirer Details */}
          <div className="lg:col-span-7">
            <section className="rounded-2xl border border-slate-200/90 bg-white p-6 shadow-sm space-y-6">
              <div className="flex items-center justify-between pb-3 border-b border-slate-100">
                <h2 className="text-lg font-bold text-slate-900">
                  Case &amp; Enquirer Details
                </h2>
                <span className="text-xs font-medium text-slate-500">
                  Fields marked * are required
                </span>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-5">
                {/* Enquiry Types Multi-Select Combobox */}
                <FormField
                  control={form.control}
                  name="enquiryType"
                  render={({ field }) => {
                    const selectedValues = Array.isArray(field.value)
                      ? field.value
                      : field.value
                      ? [field.value]
                      : [];
                    return (
                      <FormItem className="sm:col-span-2">
                        <FormLabel className="text-xs font-semibold text-slate-700">
                          Enquiry Types *
                        </FormLabel>
                        <FormControl>
                          <MultiSelectCombobox
                            options={ENQUIRY_TYPE_OPTIONS}
                            selected={selectedValues}
                            onSelectedChange={(vals) =>
                              field.onChange(
                                vals.length > 0 ? vals : ["Dispute of Delivery"]
                              )
                            }
                            placeholder="Select enquiry types..."
                            searchPlaceholder="Search enquiry types..."
                            emptyMessage="No matching enquiry types."
                            sortAlphabetically={false}
                          />
                        </FormControl>
                        <FormMessage />
                      </FormItem>
                    );
                  }}
                />

                {/* Priority Segmented Control */}
                <FormField
                  control={form.control}
                  name="priority"
                  render={({ field }) => (
                    <FormItem>
                      <FormLabel className="text-xs font-semibold text-slate-700">
                        Priority *
                      </FormLabel>
                      <FormControl>
                        <div className="grid grid-cols-3 rounded-xl border border-slate-200 bg-slate-50 p-1 gap-1">
                          {PRIORITY_OPTIONS.map((opt) => {
                            const active = field.value === opt.value;
                            return (
                              <button
                                key={opt.value}
                                type="button"
                                onClick={() => field.onChange(opt.value)}
                                className={cn(
                                  "h-8 rounded-lg text-xs font-semibold transition-all",
                                  active
                                    ? opt.value === "Urgent"
                                      ? "bg-red-600 text-white shadow-sm"
                                      : opt.value === "High"
                                      ? "bg-amber-500 text-white shadow-sm"
                                      : "bg-[#095c7b] text-white shadow-sm"
                                    : "text-slate-600 hover:text-slate-900 hover:bg-white/70"
                                )}
                              >
                                {opt.label}
                              </button>
                            );
                          })}
                        </div>
                      </FormControl>
                      <FormMessage />
                    </FormItem>
                  )}
                />

                {/* Raised By Segmented Control */}
                <FormField
                  control={form.control}
                  name="raisedBy"
                  render={({ field }) => (
                    <FormItem>
                      <FormLabel className="text-xs font-semibold text-slate-700">
                        Raised By *
                      </FormLabel>
                      <FormControl>
                        <div className="grid grid-cols-4 rounded-xl border border-slate-200 bg-slate-50 p-1 gap-1">
                          {RAISED_BY_OPTIONS.map((opt) => {
                            const active = field.value === opt.value;
                            return (
                              <button
                                key={opt.value}
                                type="button"
                                onClick={() => field.onChange(opt.value)}
                                className={cn(
                                  "h-8 rounded-lg text-xs font-semibold transition-all truncate px-1",
                                  active
                                    ? "bg-[#095c7b] text-white shadow-sm"
                                    : "text-slate-600 hover:text-slate-900 hover:bg-white/70"
                                )}
                              >
                                {opt.label}
                              </button>
                            );
                          })}
                        </div>
                      </FormControl>
                      <FormMessage />
                    </FormItem>
                  )}
                />
              </div>

              {/* Source, Assigned User, Follow-up Date */}
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
                <FormField
                  control={form.control}
                  name="source"
                  render={({ field }) => (
                    <FormItem>
                      <FormLabel className="text-xs font-semibold text-slate-700">
                        Source *
                      </FormLabel>
                      <Select
                        onValueChange={field.onChange}
                        value={field.value || undefined}
                      >
                        <FormControl>
                          <SelectTrigger className="h-10 rounded-xl border-slate-200 bg-white text-sm focus:ring-[#095c7b]">
                            <SelectValue placeholder="Select source" />
                          </SelectTrigger>
                        </FormControl>
                        <SelectContent>
                          <SelectItem value="Portal (StarTrack)">
                            Portal (StarTrack)
                          </SelectItem>
                          <SelectItem value="Phone">Phone</SelectItem>
                          <SelectItem value="Email">Email</SelectItem>
                          <SelectItem value="Website">Website</SelectItem>
                        </SelectContent>
                      </Select>
                      <FormMessage />
                    </FormItem>
                  )}
                />

                <FormField
                  control={form.control}
                  name="assignedUser"
                  render={({ field }) => (
                    <FormItem>
                      <FormLabel className="text-xs font-semibold text-slate-700">
                        Assigned User *
                      </FormLabel>
                      <FormControl>
                        <SearchableSelect
                          value={field.value || ""}
                          onValueChange={field.onChange}
                          options={csUserOptions}
                          placeholder="Select agent"
                          searchPlaceholder="Search team..."
                          triggerClassName="h-10 rounded-xl border-slate-200 bg-white text-sm"
                        />
                      </FormControl>
                      <FormMessage />
                    </FormItem>
                  )}
                />

                <FormField
                  control={form.control}
                  name="followUpDate"
                  render={({ field }) => (
                    <FormItem>
                      <FormLabel className="text-xs font-semibold text-slate-700">
                        Follow-up Date
                      </FormLabel>
                      <FormControl>
                        <Input
                          type="date"
                          {...field}
                          value={field.value || ""}
                          className="h-10 rounded-xl border-slate-200 bg-white text-sm tabular-nums focus-visible:ring-[#095c7b]"
                        />
                      </FormControl>
                      <FormMessage />
                    </FormItem>
                  )}
                />
              </div>

              {/* Enquirer Contact Row */}
              <div className="pt-5 border-t border-slate-100 space-y-3">
                <h3 className="text-xs font-bold uppercase tracking-wider text-slate-500">
                  Enquirer Contact
                </h3>
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
                  <FormField
                    control={form.control}
                    name="enquirerName"
                    render={({ field }) => (
                      <FormItem>
                        <FormLabel className="text-xs font-semibold text-slate-700">
                          Name
                        </FormLabel>
                        <FormControl>
                          <Input
                            placeholder="John Doe"
                            {...field}
                            className="h-9 rounded-xl border-slate-200 text-sm focus-visible:ring-[#095c7b]"
                          />
                        </FormControl>
                        <FormMessage />
                      </FormItem>
                    )}
                  />
                  <FormField
                    control={form.control}
                    name="enquirerPhone"
                    render={({ field }) => (
                      <FormItem>
                        <FormLabel className="text-xs font-semibold text-slate-700">
                          Phone
                        </FormLabel>
                        <FormControl>
                          <Input
                            placeholder="0400 000 000"
                            {...field}
                            className="h-9 rounded-xl border-slate-200 text-sm tabular-nums focus-visible:ring-[#095c7b]"
                          />
                        </FormControl>
                        <FormMessage />
                      </FormItem>
                    )}
                  />
                  <FormField
                    control={form.control}
                    name="enquirerEmail"
                    render={({ field }) => (
                      <FormItem>
                        <FormLabel className="text-xs font-semibold text-slate-700">
                          Email
                        </FormLabel>
                        <FormControl>
                          <Input
                            placeholder="john.doe@example.com"
                            {...field}
                            className="h-9 rounded-xl border-slate-200 text-sm focus-visible:ring-[#095c7b]"
                          />
                        </FormControl>
                        <FormMessage />
                      </FormItem>
                    )}
                  />
                </div>
              </div>

              {/* Issue Description */}
              <div className="pt-5 border-t border-slate-100">
                <FormField
                  control={form.control}
                  name="description"
                  render={({ field }) => (
                    <FormItem>
                      <FormLabel className="text-xs font-semibold text-slate-700">
                        Issue Description *
                      </FormLabel>
                      <FormControl>
                        <Textarea
                          placeholder="Provide a clear summary of the enquirer's concern, delivery discrepancy, or requested action..."
                          className="min-h-[110px] rounded-xl border-slate-200 text-sm resize-y focus-visible:ring-[#095c7b]"
                          {...field}
                        />
                      </FormControl>
                      <FormMessage />
                    </FormItem>
                  )}
                />
              </div>

              {/* Attachments */}
              <div className="space-y-3">
                <FormLabel className="text-xs font-semibold text-slate-700 block">
                  Attachments
                </FormLabel>
                <div className="relative rounded-xl border border-dashed border-slate-300 bg-slate-50/50 hover:bg-slate-50 hover:border-[#095c7b]/50 transition-colors p-4 flex items-center justify-center">
                  <input
                    type="file"
                    multiple
                    className="absolute inset-0 w-full h-full opacity-0 cursor-pointer"
                    onChange={handleFileUpload}
                    disabled={uploadingFiles}
                  />
                  <div className="flex items-center gap-3 pointer-events-none">
                    {uploadingFiles ? (
                      <Loader2 className="h-5 w-5 text-[#095c7b] animate-spin" />
                    ) : (
                      <UploadCloud className="h-5 w-5 text-[#095c7b]" />
                    )}
                    <div className="text-xs">
                      <span className="font-semibold text-[#095c7b]">
                        {uploadingFiles
                          ? "Uploading files..."
                          : "Click or drag files to attach"}
                      </span>
                      <span className="text-slate-500 ml-1">
                        (PODs, photos, emails)
                      </span>
                    </div>
                  </div>
                </div>

                {attachments.length > 0 && (
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                    {attachments.map((file, index) => (
                      <div
                        key={index}
                        className="flex items-center justify-between px-3 py-2 bg-slate-50 rounded-xl border border-slate-200 text-xs"
                      >
                        <div className="flex items-center gap-2 overflow-hidden">
                          <File className="h-4 w-4 text-[#095c7b] shrink-0" />
                          <span className="truncate font-medium text-slate-700">
                            {file.name}
                          </span>
                        </div>
                        <Button
                          type="button"
                          variant="ghost"
                          size="icon"
                          className="h-6 w-6 text-slate-400 hover:text-red-600 hover:bg-red-50 rounded-lg"
                          onClick={() => removeAttachment(index)}
                        >
                          <X className="h-3.5 w-3.5" />
                        </Button>
                      </div>
                    ))}
                  </div>
                )}
              </div>

              {/* Submit Footer */}
              <div className="pt-5 border-t border-slate-200 flex items-center justify-between gap-4">
                <div className="text-xs text-slate-500 tabular-nums">
                  {attachments.length > 0
                    ? `${attachments.length} file${attachments.length === 1 ? "" : "s"} attached`
                    : "No attachments added"}
                </div>
                <Button
                  type="submit"
                  size="lg"
                  className="bg-[#095c7b] hover:bg-[#07475f] text-white font-semibold px-7 h-11 rounded-xl shadow-sm"
                  disabled={isSubmitting || uploadingFiles}
                >
                  {isSubmitting ? (
                    <>
                      <Loader2 className="mr-2 h-4 w-4 animate-spin" />
                      Submitting...
                    </>
                  ) : (
                    <>
                      <CheckCircle2 className="mr-2 h-4 w-4" />
                      Submit Ticket
                    </>
                  )}
                </Button>
              </div>
            </section>
          </div>

          {/* Right Column (5 cols): Shipment Intelligence Dossier */}
          <div className="lg:col-span-5 lg:sticky lg:top-6">
            {trackingData ? (
              <section className="rounded-2xl border border-slate-200/90 bg-white p-5 shadow-sm">
                <Tabs defaultValue="receiver" className="w-full">
                  <TabsList className="grid grid-cols-4 bg-slate-100 p-1 rounded-xl mb-5 h-10">
                    <TabsTrigger
                      value="receiver"
                      className="text-xs font-semibold rounded-lg data-[state=active]:bg-[#095c7b] data-[state=active]:text-white"
                    >
                      Receiver
                    </TabsTrigger>
                    <TabsTrigger
                      value="tracking"
                      className="text-xs font-semibold rounded-lg data-[state=active]:bg-[#095c7b] data-[state=active]:text-white"
                    >
                      Lodgement
                    </TabsTrigger>
                    <TabsTrigger
                      value="scans"
                      className="text-xs font-semibold rounded-lg data-[state=active]:bg-[#095c7b] data-[state=active]:text-white tabular-nums"
                    >
                      Scans ({combinedScans.length})
                    </TabsTrigger>
                    <TabsTrigger
                      value="contacts"
                      className="text-xs font-semibold rounded-lg data-[state=active]:bg-[#095c7b] data-[state=active]:text-white tabular-nums"
                    >
                      Contacts
                    </TabsTrigger>
                  </TabsList>

                  {/* Tab 1: Receiver Contact */}
                  <TabsContent
                    value="receiver"
                    className="space-y-4 focus-visible:outline-none"
                  >
                    <div className="flex items-center gap-2 pb-2 border-b border-slate-100">
                      <MapPin className="h-4 w-4 text-[#095c7b]" />
                      <h3 className="text-sm font-bold text-slate-900">
                        Receiver Contact Details
                      </h3>
                    </div>

                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                      <FormField
                        control={form.control}
                        name="receiverName"
                        render={({ field }) => (
                          <FormItem>
                            <FormLabel className="text-xs font-semibold text-slate-600">
                              Receiver Name *
                            </FormLabel>
                            <FormControl>
                              <Input
                                {...field}
                                className="h-9 rounded-xl border-slate-200 text-xs focus-visible:ring-[#095c7b]"
                              />
                            </FormControl>
                            <FormMessage />
                          </FormItem>
                        )}
                      />
                      <FormField
                        control={form.control}
                        name="receiverPhone"
                        render={({ field }) => (
                          <FormItem>
                            <FormLabel className="text-xs font-semibold text-slate-600">
                              Receiver Phone
                            </FormLabel>
                            <FormControl>
                              <Input
                                {...field}
                                className="h-9 rounded-xl border-slate-200 text-xs tabular-nums focus-visible:ring-[#095c7b]"
                              />
                            </FormControl>
                            <FormMessage />
                          </FormItem>
                        )}
                      />
                      <FormField
                        control={form.control}
                        name="receiverAddress"
                        render={({ field }) => (
                          <FormItem className="sm:col-span-2">
                            <FormLabel className="text-xs font-semibold text-slate-600">
                              Delivery Address *
                            </FormLabel>
                            <FormControl>
                              <Input
                                {...field}
                                className="h-9 rounded-xl border-slate-200 text-xs focus-visible:ring-[#095c7b]"
                              />
                            </FormControl>
                            <FormMessage />
                          </FormItem>
                        )}
                      />
                      <FormField
                        control={form.control}
                        name="receiverEmail"
                        render={({ field }) => (
                          <FormItem className="sm:col-span-2">
                            <FormLabel className="text-xs font-semibold text-slate-600">
                              Receiver Email
                            </FormLabel>
                            <FormControl>
                              <Input
                                {...field}
                                className="h-9 rounded-xl border-slate-200 text-xs focus-visible:ring-[#095c7b]"
                              />
                            </FormControl>
                            <FormMessage />
                          </FormItem>
                        )}
                      />
                    </div>

                    <FormField
                      control={form.control}
                      name="hasNewReceiverDetails"
                      render={({ field }) => (
                        <FormItem className="flex flex-row items-start space-x-3 space-y-0 rounded-xl border border-slate-200 bg-slate-50/70 p-3.5">
                          <FormControl>
                            <Checkbox
                              checked={field.value}
                              onCheckedChange={(checked) => {
                                field.onChange(checked);
                                if (checked) {
                                  const currentName =
                                    form.getValues("receiverName") || "";
                                  const currentAddress =
                                    form.getValues("receiverAddress") || "";
                                  const currentPhone =
                                    form.getValues("receiverPhone") || "";
                                  const currentEmail =
                                    form.getValues("receiverEmail") || "";
                                  if (!form.getValues("newReceiverName"))
                                    form.setValue(
                                      "newReceiverName",
                                      currentName
                                    );
                                  if (!form.getValues("newReceiverAddress"))
                                    form.setValue(
                                      "newReceiverAddress",
                                      currentAddress
                                    );
                                  if (!form.getValues("newReceiverPhone"))
                                    form.setValue(
                                      "newReceiverPhone",
                                      currentPhone
                                    );
                                  if (!form.getValues("newReceiverEmail"))
                                    form.setValue(
                                      "newReceiverEmail",
                                      currentEmail
                                    );
                                }
                              }}
                            />
                          </FormControl>
                          <div className="space-y-1 leading-none">
                            <FormLabel className="text-xs font-semibold text-slate-800 cursor-pointer">
                              Flag incorrect receiver details or address
                            </FormLabel>
                            <p className="text-[11px] text-slate-500">
                              Store corrected delivery details for operations
                              reporting.
                            </p>
                          </div>
                        </FormItem>
                      )}
                    />

                    {hasNewReceiverDetails && (
                      <div className="p-4 bg-amber-50/70 rounded-xl border border-amber-200 space-y-3">
                        <div className="flex items-center gap-2 pb-2 border-b border-amber-200/70">
                          <ShieldAlert className="h-4 w-4 text-amber-600" />
                          <h4 className="text-xs font-bold text-amber-900">
                            Corrected Receiver Details
                          </h4>
                        </div>
                        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                          <FormField
                            control={form.control}
                            name="newReceiverName"
                            render={({ field }) => (
                              <FormItem>
                                <FormLabel className="text-[11px] font-semibold text-amber-800">
                                  Corrected Name
                                </FormLabel>
                                <FormControl>
                                  <Input
                                    {...field}
                                    className="border-amber-200 focus-visible:ring-amber-400 bg-white h-8 text-xs rounded-lg"
                                  />
                                </FormControl>
                                <FormMessage />
                              </FormItem>
                            )}
                          />
                          <FormField
                            control={form.control}
                            name="newReceiverPhone"
                            render={({ field }) => (
                              <FormItem>
                                <FormLabel className="text-[11px] font-semibold text-amber-800">
                                  Corrected Phone
                                </FormLabel>
                                <FormControl>
                                  <Input
                                    {...field}
                                    className="border-amber-200 focus-visible:ring-amber-400 bg-white h-8 text-xs rounded-lg tabular-nums"
                                  />
                                </FormControl>
                                <FormMessage />
                              </FormItem>
                            )}
                          />
                          <FormField
                            control={form.control}
                            name="newReceiverAddress"
                            render={({ field }) => (
                              <FormItem className="sm:col-span-2">
                                <FormLabel className="text-[11px] font-semibold text-amber-800">
                                  Corrected Address
                                </FormLabel>
                                <FormControl>
                                  <Input
                                    {...field}
                                    className="border-amber-200 focus-visible:ring-amber-400 bg-white h-8 text-xs rounded-lg"
                                  />
                                </FormControl>
                                <FormMessage />
                              </FormItem>
                            )}
                          />
                          <FormField
                            control={form.control}
                            name="newReceiverEmail"
                            render={({ field }) => (
                              <FormItem className="sm:col-span-2">
                                <FormLabel className="text-[11px] font-semibold text-amber-800">
                                  Corrected Email
                                </FormLabel>
                                <FormControl>
                                  <Input
                                    {...field}
                                    className="border-amber-200 focus-visible:ring-amber-400 bg-white h-8 text-xs rounded-lg"
                                  />
                                </FormControl>
                                <FormMessage />
                              </FormItem>
                            )}
                          />
                        </div>
                      </div>
                    )}
                  </TabsContent>

                  {/* Tab 2: Lodgement & Tracking */}
                  <TabsContent
                    value="tracking"
                    className="space-y-4 focus-visible:outline-none"
                  >
                    <div className="flex items-center gap-2 pb-2 border-b border-slate-100">
                      <Truck className="h-4 w-4 text-[#095c7b]" />
                      <h3 className="text-sm font-bold text-slate-900">
                        Tracking Status &amp; Lodgement
                      </h3>
                    </div>

                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
                      <ReadOnlySpec
                        label="Current Status"
                        value={trackingData.currentStatus || "N/A"}
                      />
                      <ReadOnlySpec
                        label="Status Fetched At"
                        value={trackingData.statusUpdatedAt || "N/A"}
                        tabular
                      />
                      <ReadOnlySpec
                        label="Last Movement"
                        value={trackingData.lastMovement || "N/A"}
                      />
                      <ReadOnlySpec
                        label="Current Depot"
                        value={trackingData.currentDepot || "N/A"}
                      />
                      <ReadOnlySpec
                        label="Sender"
                        value={trackingData.sender || "N/A"}
                        fullWidth
                      />
                      <ReadOnlySpec
                        label="Receiver"
                        value={trackingData.receiver || "N/A"}
                        fullWidth
                      />
                      <ReadOnlySpec
                        label="Service Type"
                        value={trackingData.serviceType || "MailPlus Premium"}
                        fullWidth
                      />
                    </div>

                    <div className="pt-3 border-t border-slate-100 space-y-3">
                      <h4 className="text-xs font-bold uppercase tracking-wider text-slate-500">
                        Lodgement &amp; Franchisee
                      </h4>
                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
                        <ReadOnlySpec
                          label="Lodgement Hub"
                          value={trackingData.lodgementHub || "N/A"}
                        />
                        <ReadOnlySpec
                          label="Hub Address"
                          value={trackingData.hubAddress || "N/A"}
                        />
                        <ReadOnlySpec
                          label="Lodging Driver"
                          value={trackingData.lodgingDriver || "N/A"}
                        />
                        <ReadOnlySpec
                          label="Franchisee Contact"
                          value={trackingData.franchiseeContact || "N/A"}
                        />
                        <ReadOnlySpec
                          label="Last MP Scan"
                          value={trackingData.lastScan || "N/A"}
                          fullWidth
                        />
                      </div>
                    </div>
                  </TabsContent>

                  {/* Tab 3: Scan History Timeline */}
                  <TabsContent
                    value="scans"
                    className="space-y-4 focus-visible:outline-none"
                  >
                    <div className="flex items-center justify-between pb-2 border-b border-slate-100">
                      <div className="flex items-center gap-2">
                        <Activity className="h-4 w-4 text-[#095c7b]" />
                        <h3 className="text-sm font-bold text-slate-900">
                          Scan Timeline
                        </h3>
                      </div>
                      <span className="text-xs text-slate-500 tabular-nums">
                        {combinedScans.length} events
                      </span>
                    </div>

                    <div className="max-h-[480px] overflow-y-auto pr-1">
                      {combinedScans.length > 0 ? (
                        <div className="relative pl-5 border-l-2 border-slate-200 ml-2 space-y-4">
                          {combinedScans.map((scan: any, idx: number) => (
                            <div key={idx} className="relative">
                              <span
                                className={cn(
                                  "absolute -left-[25px] top-1 bg-white border-2 rounded-full h-3.5 w-3.5 flex items-center justify-center",
                                  scan.isRealTimeApi
                                    ? "border-[#095c7b]"
                                    : "border-emerald-600"
                                )}
                              >
                                <span
                                  className={cn(
                                    "h-1.5 w-1.5 rounded-full",
                                    scan.isRealTimeApi
                                      ? "bg-[#095c7b]"
                                      : "bg-emerald-600"
                                  )}
                                />
                              </span>
                              <div className="rounded-xl border border-slate-200/80 bg-slate-50/60 p-3 space-y-1.5">
                                <div className="flex flex-wrap items-center justify-between gap-1.5">
                                  <div className="flex flex-wrap items-center gap-1.5">
                                    {scan.isRealTimeApi ? (
                                      <span className="font-bold text-[10px] text-[#095c7b] bg-[#e6f2f7] px-2 py-0.5 rounded-md">
                                        Carrier Scan
                                      </span>
                                    ) : (
                                      <span className="font-bold text-[10px] text-emerald-800 bg-emerald-100 px-2 py-0.5 rounded-md">
                                        MailPlus Scan
                                      </span>
                                    )}
                                    <span className="font-semibold text-xs text-slate-900">
                                      {scan.scan_type}
                                    </span>
                                  </div>
                                  <div className="flex items-center text-[11px] text-slate-500 gap-1 tabular-nums">
                                    <Clock className="h-3 w-3" />
                                    {scan.formattedTime || scan.updated_at}
                                  </div>
                                </div>
                                <div className="text-xs font-medium text-slate-700">
                                  {scan.partnerLocationName || "Unknown Depot"}
                                </div>
                                {scan.partnerLocationAddress && (
                                  <p className="text-[11px] text-slate-500">
                                    {scan.partnerLocationAddress}
                                  </p>
                                )}
                                <p className="text-[11px] text-slate-600">
                                  Operator:{" "}
                                  <span className="font-semibold text-slate-800">
                                    {scan.operatorName || "System / Auto"}
                                  </span>
                                </p>
                              </div>
                            </div>
                          ))}
                        </div>
                      ) : (
                        <p className="text-xs text-slate-500 py-6 text-center">
                          No scan events recorded for this consignment.
                        </p>
                      )}
                    </div>
                  </TabsContent>

                  {/* Tab 4: Company & Contacts */}
                  <TabsContent
                    value="contacts"
                    className="space-y-4 focus-visible:outline-none"
                  >
                    <div className="space-y-3">
                      <div className="flex items-center justify-between pb-2 border-b border-slate-100">
                        <div className="flex items-center gap-2">
                          <Building2 className="h-4 w-4 text-[#095c7b]" />
                          <h3 className="text-sm font-bold text-slate-900">
                            Company Information
                          </h3>
                        </div>
                        {companyId && (
                          <a
                            href={`/companies/${companyId}`}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="text-xs text-[#095c7b] hover:underline font-semibold flex items-center gap-1"
                          >
                            <ExternalLink className="h-3 w-3" />
                            View Profile
                          </a>
                        )}
                      </div>

                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                        <FormField
                          control={form.control}
                          name="customerCompany"
                          render={({ field }) => (
                            <FormItem className="sm:col-span-2">
                              <FormLabel className="text-xs font-semibold text-slate-600">
                                Company *
                              </FormLabel>
                              <FormControl>
                                <Input
                                  readOnly
                                  {...field}
                                  className="bg-slate-50 border-slate-200 text-slate-700 cursor-not-allowed h-9 text-xs font-semibold rounded-xl"
                                />
                              </FormControl>
                              <FormMessage />
                            </FormItem>
                          )}
                        />
                        <FormField
                          control={form.control}
                          name="customerAccountNumber"
                          render={({ field }) => (
                            <FormItem>
                              <FormLabel className="text-xs font-semibold text-slate-600">
                                Account Number *
                              </FormLabel>
                              <FormControl>
                                <Input
                                  readOnly
                                  {...field}
                                  className="bg-slate-50 border-slate-200 text-slate-700 cursor-not-allowed h-9 text-xs tabular-nums rounded-xl"
                                />
                              </FormControl>
                              <FormMessage />
                            </FormItem>
                          )}
                        />
                        <FormField
                          control={form.control}
                          name="customerTier"
                          render={({ field }) => (
                            <FormItem>
                              <FormLabel className="text-xs font-semibold text-slate-600">
                                Customer Tier
                              </FormLabel>
                              <Select
                                onValueChange={field.onChange}
                                value={field.value || "Standard"}
                              >
                                <FormControl>
                                  <SelectTrigger className="border-slate-200 focus:ring-[#095c7b] bg-white h-9 text-xs rounded-xl">
                                    <SelectValue placeholder="Tier" />
                                  </SelectTrigger>
                                </FormControl>
                                <SelectContent>
                                  <SelectItem value="Standard">
                                    Standard
                                  </SelectItem>
                                  <SelectItem value="National Account">
                                    National Account
                                  </SelectItem>
                                  <SelectItem value="VIP">VIP</SelectItem>
                                </SelectContent>
                              </Select>
                              <FormMessage />
                            </FormItem>
                          )}
                        />
                      </div>
                    </div>

                    {companyContacts.length > 0 && (
                      <div className="pt-3 border-t border-slate-100 space-y-2.5">
                        <div className="flex items-center gap-2">
                          <Users className="h-4 w-4 text-[#095c7b]" />
                          <h4 className="text-xs font-bold text-slate-700">
                            Quick-Select Company Contact
                          </h4>
                        </div>
                        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                          {companyContacts.map((contact) => {
                            const isSelected =
                              form.watch("customerContactName") ===
                                contact.name &&
                              form.watch("customerEmail") === contact.email;
                            return (
                              <button
                                key={contact.id}
                                type="button"
                                onClick={() => {
                                  form.setValue(
                                    "customerContactName",
                                    contact.name || ""
                                  );
                                  form.setValue(
                                    "customerEmail",
                                    contact.email || ""
                                  );
                                  form.setValue(
                                    "customerPhone",
                                    contact.phone || ""
                                  );
                                }}
                                className={cn(
                                  "text-left p-2.5 rounded-xl border transition-all flex flex-col justify-between gap-1",
                                  isSelected
                                    ? "border-[#095c7b] bg-[#e6f2f7] ring-1 ring-[#095c7b]"
                                    : "border-slate-200 hover:border-[#095c7b]/50 hover:bg-slate-50 bg-white"
                                )}
                              >
                                <div className="truncate">
                                  <p className="text-xs font-bold text-slate-900 truncate">
                                    {contact.name}
                                  </p>
                                  {contact.title && (
                                    <p className="text-[11px] text-slate-500 truncate">
                                      {contact.title}
                                    </p>
                                  )}
                                </div>
                                {contact.email && (
                                  <p className="text-[11px] text-slate-600 truncate flex items-center gap-1">
                                    <Mail className="h-3 w-3 shrink-0" />
                                    {contact.email}
                                  </p>
                                )}
                              </button>
                            );
                          })}
                        </div>
                      </div>
                    )}

                    <div className="pt-3 border-t border-slate-100 space-y-3">
                      <div className="flex items-center justify-between">
                        <div className="flex items-center gap-2">
                          <User className="h-4 w-4 text-[#095c7b]" />
                          <h4 className="text-xs font-bold text-slate-700">
                            Customer Contact (Optional)
                          </h4>
                        </div>
                        {(form.watch("customerContactName") ||
                          form.watch("customerEmail") ||
                          form.watch("customerPhone")) && (
                          <button
                            type="button"
                            onClick={() => {
                              form.setValue("customerContactName", "");
                              form.setValue("customerEmail", "");
                              form.setValue("customerPhone", "");
                            }}
                            className="text-xs text-red-600 hover:underline font-semibold"
                          >
                            Clear
                          </button>
                        )}
                      </div>
                      <div className="grid grid-cols-1 gap-3">
                        <FormField
                          control={form.control}
                          name="customerContactName"
                          render={({ field }) => (
                            <FormItem>
                              <FormLabel className="text-xs font-semibold text-slate-600">
                                Contact Name
                              </FormLabel>
                              <FormControl>
                                <Input
                                  {...field}
                                  placeholder="Optional contact name"
                                  className="border-slate-200 focus-visible:ring-[#095c7b] h-9 text-xs rounded-xl"
                                />
                              </FormControl>
                              <FormMessage />
                            </FormItem>
                          )}
                        />
                        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                          <FormField
                            control={form.control}
                            name="customerEmail"
                            render={({ field }) => (
                              <FormItem>
                                <FormLabel className="text-xs font-semibold text-slate-600">
                                  Email
                                </FormLabel>
                                <FormControl>
                                  <Input
                                    {...field}
                                    placeholder="Optional email"
                                    className="border-slate-200 focus-visible:ring-[#095c7b] h-9 text-xs rounded-xl"
                                  />
                                </FormControl>
                                <FormMessage />
                              </FormItem>
                            )}
                          />
                          <FormField
                            control={form.control}
                            name="customerPhone"
                            render={({ field }) => (
                              <FormItem>
                                <FormLabel className="text-xs font-semibold text-slate-600">
                                  Phone
                                </FormLabel>
                                <FormControl>
                                  <Input
                                    {...field}
                                    placeholder="Optional phone"
                                    className="border-slate-200 focus-visible:ring-[#095c7b] h-9 text-xs tabular-nums rounded-xl"
                                  />
                                </FormControl>
                                <FormMessage />
                              </FormItem>
                            )}
                          />
                        </div>
                      </div>
                    </div>
                  </TabsContent>
                </Tabs>
              </section>
            ) : (
              <section className="rounded-2xl border border-slate-200/90 bg-white p-6 shadow-sm space-y-5">
                <div className="flex items-center gap-3 pb-3 border-b border-slate-100">
                  <div className="h-9 w-9 rounded-xl bg-[#e6f2f7] text-[#095c7b] flex items-center justify-center shrink-0">
                    <Activity className="h-5 w-5" />
                  </div>
                  <div>
                    <h3 className="text-sm font-bold text-slate-900">
                      Shipment Intelligence
                    </h3>
                    <p className="text-xs text-slate-500">
                      Populates automatically on barcode or order lookup.
                    </p>
                  </div>
                </div>

                <div className="space-y-3">
                  {[
                    {
                      icon: MapPin,
                      title: "Receiver & Address Verification",
                      desc: "Verify delivery details or flag an incorrect address for operations.",
                    },
                    {
                      icon: Truck,
                      title: "Lodgement & Franchisee Telemetry",
                      desc: "Inspect current depot, lodging hub, driver, and service level.",
                    },
                    {
                      icon: Clock,
                      title: "Unified Scan Timeline",
                      desc: "Cross-reference MailPlus internal scans with real-time carrier events.",
                    },
                    {
                      icon: Building2,
                      title: "Company Account & Contacts",
                      desc: "View customer tier, account number, and quick-select contacts.",
                    },
                  ].map((item) => {
                    const Icon = item.icon;
                    return (
                      <div
                        key={item.title}
                        className="flex items-start gap-3 rounded-xl border border-slate-100 bg-slate-50/60 p-3"
                      >
                        <Icon className="h-4 w-4 text-[#095c7b] mt-0.5 shrink-0" />
                        <div>
                          <div className="text-xs font-semibold text-slate-800">
                            {item.title}
                          </div>
                          <div className="text-[11px] text-slate-500 mt-0.5">
                            {item.desc}
                          </div>
                        </div>
                      </div>
                    );
                  })}
                </div>
              </section>
            )}
          </div>
        </div>
      </form>
    </Form>
  );
}

function ReadOnlySpec({
  label,
  value,
  fullWidth = false,
  tabular = false,
}: {
  label: string;
  value: string;
  fullWidth?: boolean;
  tabular?: boolean;
}) {
  return (
    <div
      className={cn(
        "rounded-xl border border-slate-200/80 bg-slate-50/70 px-3 py-2",
        fullWidth && "sm:col-span-2"
      )}
    >
      <div className="text-[11px] font-medium text-slate-500">{label}</div>
      <div
        className={cn(
          "text-xs font-semibold text-slate-900 mt-0.5 break-words",
          tabular && "tabular-nums"
        )}
      >
        {value}
      </div>
    </div>
  );
}
