"use client"

import React, { useState, useEffect } from 'react';
import { useParams } from 'next/navigation';
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Loader, FullScreenLoader } from '@/components/ui/loader';
import { Calendar } from '@/components/ui/calendar';
import { Label } from '@/components/ui/label';
import { RadioGroup, RadioGroupItem } from '@/components/ui/radio-group';
import { toast } from 'sonner';
import { format, isBefore, startOfDay } from 'date-fns';
import { formatInTimezone } from '@/lib/utils';
import { isWeekendOrPublicHoliday } from '@/lib/australian-holidays';
import {
  AUSTRALIAN_TIMEZONES,
  getAustralianTzAbbreviation,
  isValidAustralianTimezone,
} from '@/lib/australian-timezones';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { Phone, Video, Calendar as CalendarIcon, CheckCircle2, Clock, Globe, Mail, Smartphone } from 'lucide-react';

function normalizeToSelectableAustralianTimezone(tz?: string | null): string {
  if (!tz || !isValidAustralianTimezone(tz)) return 'Australia/Sydney';
  if (tz === 'Australia/Melbourne' || tz === 'Australia/Hobart' || tz === 'Australia/Canberra') {
    return 'Australia/Sydney';
  }
  return tz;
}

function getTimezoneShortLabel(tz: string): string {
  return AUSTRALIAN_TIMEZONES.find((t) => t.value === tz)?.shortLabel || tz.replace('Australia/', '').replace('_', ' ');
}

interface AvailableSlot {
  start: string; // ISO string
  end: string;
  formattedTime?: string;
}


export default function BookingPage() {
  const params = useParams();
  const searchParams = typeof window !== 'undefined' ? new URLSearchParams(window.location.search) : null;
  const bookingUrlId = params.bookingUrlId as string;
  const isEmbed = searchParams?.get('embed') === 'true';
  const rescheduleAppointmentId = searchParams?.get('reschedule');

  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [leadName, setLeadName] = useState('');
  const [contactName, setContactName] = useState('');
  const [contactEmail, setContactEmail] = useState('');
  const [amName, setAmName] = useState('');
  const [amId, setAmId] = useState('');
  const [amEmail, setAmEmail] = useState('');
  const [amMobile, setAmMobile] = useState('');

  const [isGeneralBooking, setIsGeneralBooking] = useState(false);
  const [firstName, setFirstName] = useState('');
  const [lastName, setLastName] = useState('');
  const [phone, setPhone] = useState('');
  const [email, setEmail] = useState('');

  const [selectedDate, setSelectedDate] = useState<Date | undefined>(new Date());
  const [availableSlots, setAvailableSlots] = useState<AvailableSlot[]>([]);
  const [loadingSlots, setLoadingSlots] = useState(false);
  const [selectedSlot, setSelectedSlot] = useState<string | null>(null);

  const [meetingType, setMeetingType] = useState<'phone' | 'teams'>('phone');
  const [additionalEmails, setAdditionalEmails] = useState('');
  const [isBooking, setIsBooking] = useState(false);
  const [isSuccess, setIsSuccess] = useState(false);
  const [isCancelled, setIsCancelled] = useState(false);
  const [isCancelling, setIsCancelling] = useState(false);
  const [customerTimezone, setCustomerTimezone] = useState<string>('Australia/Sydney');

  // Fetch lead and AM info
  useEffect(() => {
    async function init() {
      try {
        const res = await fetch(`/api/calendar/availability?bookingUrlId=${bookingUrlId}`);
        const data = await res.json();
        if (!res.ok) throw new Error(data.error || 'Failed to load booking info');

        setLeadName(data.leadName);
        setContactName(data.contactName);
        setContactEmail(data.contactEmail);
        setAmName(data.amName);
        setAmId(data.amId);
        setAmEmail(data.amEmail || '');
        setAmMobile(data.amMobile || '');
        setIsGeneralBooking(!!data.isGeneralBooking);
        if (data.defaultMeetingType) {
          setMeetingType(data.defaultMeetingType);
        }
        const apiTz = data.customerTimezone || data.timezone;
        if (apiTz && isValidAustralianTimezone(apiTz)) {
          setCustomerTimezone(normalizeToSelectableAustralianTimezone(apiTz));
        } else {
          const browserTz = Intl.DateTimeFormat().resolvedOptions().timeZone;
          setCustomerTimezone(normalizeToSelectableAustralianTimezone(browserTz));
        }
      } catch (err: any) {
        setError(err.message);
      } finally {
        setLoading(false);
      }
    }
    init();
  }, [bookingUrlId]);

  // Fetch slots when date changes
  useEffect(() => {
    async function fetchSlots() {
      if (!selectedDate || !amId) return;
      setLoadingSlots(true);
      setSelectedSlot(null);
      try {
        const y = selectedDate.getFullYear();
        const m = String(selectedDate.getMonth() + 1).padStart(2, '0');
        const d = String(selectedDate.getDate()).padStart(2, '0');
        const dateStr = `${y}-${m}-${d}`;
        const res = await fetch(`/api/calendar/availability?amId=${amId}&date=${dateStr}`);
        const data = await res.json();

        if (!res.ok) throw new Error(data.error || 'Failed to fetch slots');
        setAvailableSlots(data.slots || []);
      } catch (err: any) {
        toast.error('Failed to load available times');
        setAvailableSlots([]);
      } finally {
        setLoadingSlots(false);
      }
    }
    fetchSlots();
  }, [selectedDate, amId]);

  const handleBook = async () => {
    if (!selectedSlot) return;
    if (isGeneralBooking) {
      if (!firstName.trim() || !lastName.trim() || !email.trim()) {
        toast.error('Please enter your first name, last name, and email.');
        return;
      }
    }
    setIsBooking(true);
    try {
      const res = await fetch('/api/calendar/book', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          bookingUrlId,
          amId,
          slot: selectedSlot,
          meetingType,
          rescheduleAppointmentId,
          additionalEmails,
          customerTimezone,
          ...(isGeneralBooking ? { firstName, lastName, phone, email } : {})
        })
      });

      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Failed to book appointment');

      setIsSuccess(true);
    } catch (err: any) {
      toast.error(err.message);
    } finally {
      setIsBooking(false);
    }
  };

  const handleCancel = async () => {
    if (!rescheduleAppointmentId) return;
    const confirmCancel = window.confirm("Are you sure you want to cancel this appointment?");
    if (!confirmCancel) return;

    setIsCancelling(true);
    try {
      const res = await fetch('/api/calendar/cancel', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          bookingUrlId,
          appointmentId: rescheduleAppointmentId
        })
      });

      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Failed to cancel appointment');

      setIsCancelled(true);
      toast.success('Appointment cancelled successfully');
    } catch (err: any) {
      toast.error(err.message);
    } finally {
      setIsCancelling(false);
    }
  };

  if (loading) return <FullScreenLoader />;

  if (error) {
    return (
      <div className="flex justify-center items-center h-screen bg-slate-50">
        <Card className="max-w-md w-full mx-4 shadow-lg border-destructive/20">
          <CardHeader>
            <CardTitle className="text-destructive">Booking Unavailable</CardTitle>
            <CardDescription>{error}</CardDescription>
          </CardHeader>
        </Card>
      </div>
    );
  }

  if (isCancelled) {
    return (
      <div className="flex justify-center items-center min-h-screen bg-background p-4">
        <Card className="max-w-md w-full shadow-lg border-destructive/10 text-center rounded-2xl overflow-hidden">
          <CardContent className="pt-10 pb-10 flex flex-col items-center">
            <div className="h-20 w-20 bg-red-100 text-red-600 rounded-full flex items-center justify-center mb-6">
              <CheckCircle2 className="h-10 w-10 text-red-600" />
            </div>
            <h2 className="text-2xl font-bold text-slate-900 mb-2">Appointment Cancelled</h2>
            <p className="text-slate-600 px-4">
              Your appointment has been successfully cancelled and removed from all calendars.
            </p>
          </CardContent>
        </Card>
      </div>
    );
  }

  if (isSuccess) {
    return (
      <div className="flex justify-center items-center min-h-screen bg-background p-4">
        <Card className="max-w-md w-full shadow-lg border-emerald-100 text-center rounded-2xl overflow-hidden">
          <CardContent className="pt-10 pb-10 flex flex-col items-center">
            <div className="h-20 w-20 bg-emerald-100 text-emerald-600 rounded-full flex items-center justify-center mb-6">
              <CheckCircle2 className="h-10 w-10" />
            </div>
            <h2 className="text-2xl font-bold text-slate-900 mb-2">{rescheduleAppointmentId ? 'Appointment Rescheduled' : 'You are scheduled'}</h2>
            <p className="text-slate-600 mb-8 px-4">
              {rescheduleAppointmentId ? 'Your appointment has been updated and a new calendar invitation has been sent.' : 'A calendar invitation has been sent to your email address.'}
            </p>
            {selectedSlot && (
              <div className="bg-white p-6 rounded-xl w-full border border-slate-200 shadow-sm mb-6 text-left space-y-4">
                <div>
                  <p className="text-sm font-semibold text-slate-500 uppercase tracking-wider mb-1">What</p>
                  <p className="text-slate-900 font-medium text-lg">Discussion with {amName}</p>
                </div>
                <div>
                  <p className="text-sm font-semibold text-slate-500 uppercase tracking-wider mb-1">When ({getTimezoneShortLabel(customerTimezone)})</p>
                  <div className="text-slate-900 font-medium space-y-1">
                    <div className="flex items-center gap-2">
                      <CalendarIcon className="h-4 w-4 text-[#095c7b]" />
                      <span>{formatInTimezone(selectedSlot, customerTimezone, { weekday: 'long', month: 'long', day: 'numeric', year: 'numeric' })}</span>
                    </div>
                    <div className="flex items-center gap-2 text-slate-700 pl-6">
                      <Clock className="h-4 w-4 text-slate-400" />
                      <span className="font-semibold text-base text-[#095c7b]">
                        {formatInTimezone(selectedSlot, customerTimezone, { hour: 'numeric', minute: '2-digit', hour12: true })} {getAustralianTzAbbreviation(selectedSlot, customerTimezone)} ({getTimezoneShortLabel(customerTimezone)})
                      </span>
                    </div>
                  </div>
                </div>
                <div>
                  <p className="text-sm font-semibold text-slate-500 uppercase tracking-wider mb-1">How</p>
                  <p className="text-slate-900 flex items-center gap-2 font-medium">
                    {meetingType === 'teams' ? <Video className="h-4 w-4 text-blue-600" /> : <Phone className="h-4 w-4 text-emerald-600" />}
                    {meetingType === 'teams' ? 'Microsoft Teams Meeting' : 'Phone Call'}
                  </p>
                </div>
              </div>
            )}
          </CardContent>
        </Card>
      </div>
    );
  }

  return (
    <div className={isEmbed ? "w-full h-full bg-background" : "min-h-screen bg-background py-12 px-4 sm:px-6 lg:px-8 flex items-center justify-center text-[#2c5046]"}>
      <div className={isEmbed ? "w-full max-w-full" : "max-w-[1100px] w-full"}>
        <div className={isEmbed ? "w-full" : "bg-card shadow-xl rounded-2xl overflow-hidden border border-slate-200 flex flex-col md:flex-row min-h-[600px]"}>

          {/* Left Panel: Meeting Details */}
          <div className="w-full md:w-[350px] bg-background p-8 border-b md:border-b-0 md:border-r border-slate-200 flex flex-col">
            <h1 className="text-3xl font-bold text-[#2c5046] mb-4 leading-tight">
              {rescheduleAppointmentId
                ? `Reschedule Appointment with: ${amName || 'Account Manager'}`
                : `Quick Discovery Call with: ${amName || 'Account Manager'}`}
            </h1>

            {(amEmail || amMobile) && (
              <div className="mb-6 space-y-2 text-slate-600 font-medium text-sm">
                {amEmail && (
                  <div className="flex items-center">
                    <Mail className="h-4 w-4 mr-3 text-slate-400 shrink-0" />
                    <a href={`mailto:${amEmail}`} className="hover:underline text-slate-700 truncate">{amEmail}</a>
                  </div>
                )}
                {amMobile && (
                  <div className="flex items-center">
                    <Smartphone className="h-4 w-4 mr-3 text-slate-400 shrink-0" />
                    <a href={`tel:${amMobile}`} className="hover:underline text-slate-700">{amMobile}</a>
                  </div>
                )}
              </div>
            )}

            <div className="space-y-4 mb-8">
              {!isGeneralBooking && (
                <div className="flex items-start text-slate-600 font-medium">
                  <Globe className="h-5 w-5 mr-3 mt-0.5 text-slate-400 shrink-0" />
                  <div className="flex flex-col overflow-hidden w-full">
                    <span className="truncate">{contactName}</span>
                    {contactEmail && <span className="text-sm font-normal text-slate-500 truncate">{contactEmail}</span>}
                  </div>
                </div>
              )}
              <div className="flex items-center text-slate-600 font-medium">
                <Clock className="h-5 w-5 mr-3 text-slate-400" />
                30 min
              </div>
              <div className="flex items-center text-slate-600 font-medium">
                <Globe className="h-5 w-5 mr-3 text-[#095c7b] shrink-0" />
                <span className="text-[#095c7b] font-semibold">
                  {getTimezoneShortLabel(customerTimezone)} ({getAustralianTzAbbreviation(selectedDate || new Date(), customerTimezone)})
                </span>
              </div>
              <div className="flex items-center text-slate-600 font-medium">
                {meetingType === 'teams' ? (
                  <>
                    <Video className="h-5 w-5 mr-3 text-slate-400" />
                    Web conferencing details provided upon confirmation.
                  </>
                ) : (
                  <>
                    <Phone className="h-5 w-5 mr-3 text-slate-400" />
                    We will call you at your registered phone number.
                  </>
                )}
              </div>
            </div>

            <p className="text-slate-600 leading-relaxed mt-auto border-t border-slate-200 pt-6">
              Schedule a time to discuss solutions for <span className="font-semibold text-slate-900">{leadName}</span>.
            </p>
            {rescheduleAppointmentId && (
              <div className="mt-8 pt-6 border-t border-slate-200">
                <p className="text-sm text-slate-500 mb-3">No longer need to meet?</p>
                <Button
                  variant="outline"
                  className="w-full text-red-600 hover:text-red-700 hover:bg-red-50 border-red-200 hover:border-red-300 font-semibold"
                  disabled={isCancelling}
                  onClick={handleCancel}
                >
                  {isCancelling ? <Loader className="h-4 w-4 mr-2" /> : 'Cancel Appointment'}
                </Button>
              </div>
            )}
          </div>

          {/* Right Panel: Calendar & Selection */}
          <div className="flex-1 p-8">
            <div className={`flex flex-col lg:flex-row gap-8 ${selectedSlot ? 'lg:justify-between' : 'lg:justify-center'}`}>

              {/* Calendar Section */}
              <div className="flex-1 max-w-[400px] mx-auto">
                <h3 className="text-xl font-semibold text-[#2c5046] mb-6 text-center lg:text-left">Select a Date & Time</h3>
                <div className="w-full flex justify-center lg:justify-start">
                  <Calendar
                    mode="single"
                    selected={selectedDate}
                    onSelect={setSelectedDate}
                    disabled={(date) => isBefore(startOfDay(date), startOfDay(new Date())) || isWeekendOrPublicHoliday(date)}
                    className="p-0 bg-transparent rounded-lg"
                    classNames={{
                      head_cell: "text-slate-500 font-medium w-10 h-10 text-sm",
                      cell: "w-10 h-10 text-center text-sm p-0 relative [&:has([aria-selected])]:bg-slate-100 first:[&:has([aria-selected])]:rounded-l-md last:[&:has([aria-selected])]:rounded-r-md focus-within:relative focus-within:z-20",
                      day: "h-10 w-10 p-0 font-medium text-[#2c5046] hover:bg-slate-100 rounded-full transition-colors",
                      selected: "!bg-[#eaef42] !text-[#2c5046] hover:!bg-[#eaef42]/90 focus:!bg-[#eaef42] rounded-full",
                      today: "!bg-slate-100 text-[#2c5046] rounded-full",
                      outside: "text-slate-300 opacity-50",
                      disabled: "text-slate-300 opacity-50",
                      month_caption: "flex justify-center gap-3 pt-1 relative items-center mb-4",
                      nav: "flex items-center gap-1",
                      button_previous: "!relative !left-auto !top-auto h-7 w-7 bg-transparent p-0 text-[#2c5046] hover:bg-slate-200 rounded-md",
                      button_next: "!relative !right-auto !top-auto h-7 w-7 bg-transparent p-0 text-[#2c5046] hover:bg-slate-200 rounded-md",
                      caption_label: "text-base font-bold text-[#2c5046]"
                    }}
                  />
                </div>
              </div>

              {/* Time Slots Section */}
              {selectedDate && (
                <div className="w-full lg:w-[320px] flex flex-col h-full animate-in slide-in-from-right-4 duration-300 fade-in">
                  <div className="mb-5 text-center lg:text-left">
                    <h3 className="text-lg font-bold text-slate-800">
                      {formatInTimezone(selectedDate, customerTimezone, { weekday: 'long', month: 'long', day: 'numeric' })}
                    </h3>
                    <div className="mt-2 flex items-center justify-center lg:justify-start gap-1.5">
                      <Globe className="h-3.5 w-3.5 shrink-0 text-[#095c7b]" />
                      <Select value={customerTimezone} onValueChange={setCustomerTimezone}>
                        <SelectTrigger className="h-8 w-auto min-w-[230px] text-xs font-semibold bg-[#095c7b]/10 text-[#095c7b] border-[#095c7b]/20 rounded-full px-3">
                          <SelectValue />
                        </SelectTrigger>
                        <SelectContent>
                          {AUSTRALIAN_TIMEZONES.map((tz) => (
                            <SelectItem key={tz.value} value={tz.value} className="text-xs">
                              {tz.label}
                            </SelectItem>
                          ))}
                        </SelectContent>
                      </Select>
                    </div>
                  </div>

                  <div className="flex-1 max-h-[380px] overflow-y-auto pr-3 space-y-2.5 scrollbar-thin scrollbar-thumb-slate-200 pb-4">
                    {loadingSlots ? (
                      <div className="flex justify-center py-12"><Loader /></div>
                    ) : availableSlots.length === 0 ? (
                      <div className="bg-slate-50 border border-slate-200 rounded-lg p-6 text-center text-slate-500">
                        No available times on this date.
                      </div>
                    ) : (
                      availableSlots.map((slot) => {
                        const timeString = formatInTimezone(slot.start, customerTimezone, { hour: 'numeric', minute: '2-digit', hour12: true });
                        const tzAbbr = getAustralianTzAbbreviation(slot.start, customerTimezone);
                        const isSelected = selectedSlot === slot.start;
                        return (
                          <Button
                            key={slot.start}
                            variant="outline"
                            className={`w-full justify-between px-4 h-14 text-base font-semibold transition-all rounded-lg border ${isSelected ? 'bg-[#095c7b] text-white border-[#095c7b] shadow-md ring-2 ring-[#095c7b]/20 ring-offset-2' : 'border-slate-300 text-[#2c5046] hover:border-[#095c7b] hover:text-[#095c7b] bg-white hover:bg-slate-50'}`}
                            onClick={() => setSelectedSlot(slot.start)}
                          >
                            <span>{timeString}</span>
                            <span className={`text-xs font-medium px-2 py-0.5 rounded ${isSelected ? 'bg-white/20 text-white' : 'bg-slate-100 text-slate-600'}`}>
                              {tzAbbr}
                            </span>
                          </Button>
                        );
                      })
                    )}
                  </div>
                </div>
              )}
            </div>

            {/* Bottom Selection Area */}
            {selectedSlot && (
              <div className="mt-10 pt-8 border-t border-slate-200 animate-in fade-in slide-in-from-bottom-4 duration-500 max-w-[600px] mx-auto lg:mx-0">
                <div className="bg-[#095c7b]/5 border border-[#095c7b]/25 rounded-xl p-4 mb-6 flex flex-col sm:flex-row sm:items-center justify-between gap-3 shadow-sm">
                  <div>
                    <p className="text-xs uppercase tracking-wider text-slate-500 font-bold mb-0.5">Selected Appointment Time</p>
                    <p className="font-bold text-slate-900 text-base">
                      {formatInTimezone(selectedSlot, customerTimezone, { weekday: 'short', month: 'short', day: 'numeric', year: 'numeric' })} at {formatInTimezone(selectedSlot, customerTimezone, { hour: 'numeric', minute: '2-digit', hour12: true })}
                    </p>
                  </div>
                  <div className="shrink-0">
                    <span className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-bold bg-[#095c7b] text-white shadow-sm">
                      <Globe className="h-3.5 w-3.5" />
                      {getTimezoneShortLabel(customerTimezone)} ({getAustralianTzAbbreviation(selectedSlot, customerTimezone)})
                    </span>
                  </div>
                </div>
                {isGeneralBooking && (
                  <div className="space-y-4 mb-8">
                    <h3 className="text-lg font-bold text-[#2c5046]">Your Details</h3>
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                      <div className="space-y-2">
                        <Label htmlFor="firstName" className="text-sm font-semibold text-[#2c5046]">First Name *</Label>
                        <input
                          id="firstName"
                          type="text"
                          required
                          value={firstName}
                          onChange={(e) => setFirstName(e.target.value)}
                          placeholder="John"
                          className="w-full h-12 px-4 rounded-xl border border-slate-300 focus:outline-none focus:ring-2 focus:ring-[#095c7b] focus:border-[#095c7b] bg-white text-slate-800 text-sm"
                        />
                      </div>
                      <div className="space-y-2">
                        <Label htmlFor="lastName" className="text-sm font-semibold text-[#2c5046]">Last Name *</Label>
                        <input
                          id="lastName"
                          type="text"
                          required
                          value={lastName}
                          onChange={(e) => setLastName(e.target.value)}
                          placeholder="Doe"
                          className="w-full h-12 px-4 rounded-xl border border-slate-300 focus:outline-none focus:ring-2 focus:ring-[#095c7b] focus:border-[#095c7b] bg-white text-slate-800 text-sm"
                        />
                      </div>
                    </div>
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                      <div className="space-y-2">
                        <Label htmlFor="email" className="text-sm font-semibold text-[#2c5046]">Email Address *</Label>
                        <input
                          id="email"
                          type="email"
                          required
                          value={email}
                          onChange={(e) => setEmail(e.target.value)}
                          placeholder="john.doe@example.com"
                          className="w-full h-12 px-4 rounded-xl border border-slate-300 focus:outline-none focus:ring-2 focus:ring-[#095c7b] focus:border-[#095c7b] bg-white text-slate-800 text-sm"
                        />
                      </div>
                      <div className="space-y-2">
                        <Label htmlFor="phone" className="text-sm font-semibold text-[#2c5046]">Phone Number</Label>
                        <input
                          id="phone"
                          type="tel"
                          value={phone}
                          onChange={(e) => setPhone(e.target.value)}
                          placeholder="0412 345 678"
                          className="w-full h-12 px-4 rounded-xl border border-slate-300 focus:outline-none focus:ring-2 focus:ring-[#095c7b] focus:border-[#095c7b] bg-white text-slate-800 text-sm"
                        />
                      </div>
                    </div>
                  </div>
                )}

                <h3 className="text-lg font-bold text-[#2c5046] mb-4">How would you like to meet?</h3>
                <RadioGroup value={meetingType} onValueChange={(val: any) => setMeetingType(val)} className="flex flex-col sm:flex-row gap-4 mb-8">
                  <div
                    className={`flex-1 flex items-center p-4 rounded-xl border-2 cursor-pointer transition-all ${meetingType === 'phone' ? 'border-[#095c7b] bg-slate-50' : 'border-slate-200 hover:border-[#095c7b]/50 bg-white'}`}
                    onClick={() => setMeetingType('phone')}
                  >
                    <RadioGroupItem value="phone" id="r1" className="sr-only" />
                    <Label htmlFor="r1" className="flex items-center gap-3 cursor-pointer text-base font-medium text-[#2c5046] w-full">
                      <div className={`p-2 rounded-lg ${meetingType === 'phone' ? 'bg-[#095c7b] text-white' : 'bg-slate-100 text-slate-600'}`}>
                        <Phone className="h-5 w-5" />
                      </div>
                      Phone Call
                    </Label>
                  </div>
                  <div
                    className={`flex-1 flex items-center p-4 rounded-xl border-2 cursor-pointer transition-all ${meetingType === 'teams' ? 'border-[#095c7b] bg-slate-50' : 'border-slate-200 hover:border-[#095c7b]/50 bg-white'}`}
                    onClick={() => setMeetingType('teams')}
                  >
                    <RadioGroupItem value="teams" id="r2" className="sr-only" />
                    <Label htmlFor="r2" className="flex items-center gap-3 cursor-pointer text-base font-medium text-[#2c5046] w-full">
                      <div className={`p-2 rounded-lg ${meetingType === 'teams' ? 'bg-[#095c7b] text-white' : 'bg-slate-100 text-slate-600'}`}>
                        <Video className="h-5 w-5" />
                      </div>
                      Microsoft Teams
                    </Label>
                  </div>
                </RadioGroup>

                {meetingType === 'teams' && (
                  <div className="space-y-2 mb-8 animate-in fade-in duration-200">
                    <Label htmlFor="additionalEmails" className="text-sm font-semibold text-[#2c5046]">
                      Additional Attendees Email(s) (Optional)
                    </Label>
                    <input
                      id="additionalEmails"
                      type="text"
                      value={additionalEmails}
                      onChange={(e) => setAdditionalEmails(e.target.value)}
                      placeholder="e.g. colleague@company.com, manager@company.com"
                      className="w-full h-12 px-4 rounded-xl border border-slate-300 focus:outline-none focus:ring-2 focus:ring-[#095c7b] focus:border-[#095c7b] bg-white text-slate-800 text-sm"
                    />
                    <p className="text-xs text-slate-500">
                      Separate multiple email addresses with commas. All attendees will receive calendar invitations and meeting links.
                    </p>
                  </div>
                )}

                <Button
                  className="w-full h-14 text-lg font-bold bg-[#095c7b] hover:bg-[#095c7b]/90 text-white rounded-xl shadow-lg hover:shadow-xl transition-all"
                  onClick={handleBook}
                  disabled={isBooking}
                >
                  {isBooking ? (
                    <Loader className="h-6 w-6 text-white" />
                  ) : (
                    `Confirm Booking for ${formatInTimezone(selectedSlot, customerTimezone, { hour: 'numeric', minute: '2-digit', hour12: true })} ${getAustralianTzAbbreviation(selectedSlot, customerTimezone)}`
                  )}
                </Button>
              </div>
            )}
          </div>

        </div>
      </div>
    </div>
  );
}
