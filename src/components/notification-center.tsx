'use client';

import { useState, useEffect, useMemo } from 'react';
import { useRouter, usePathname } from 'next/navigation';
import { Bell, Check, Trash2, Info, AlertTriangle, Phone, FileText, Send, Clock, MessageSquare, MailCheck, Receipt, ShieldCheck } from 'lucide-react';
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from '@/components/ui/popover';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { ScrollArea } from '@/components/ui/scroll-area';
import { useAuth } from '@/hooks/use-auth';
import { firestore } from '@/lib/firebase';
import { collection, query, where, onSnapshot, orderBy, limit } from 'firebase/firestore';
import { markNotificationAsRead, markAllNotificationsAsRead } from '@/services/firebase';
import { formatDistanceToNow, format, subMonths } from 'date-fns';
import { cn } from '@/lib/utils';
import Link from 'next/link';

interface Notification {
    id: string;
    title: string;
    message: string;
    type: string;
    createdAt: string;
    isRead: boolean;
    callId?: string;
    ticketId?: string;
    link?: string;
}

export function NotificationCenter() {
    const [notifications, setNotifications] = useState<Notification[]>([]);
    const [open, setOpen] = useState(false);
    const [pendingInvoicingAlert, setPendingInvoicingAlert] = useState<{
        billingMonth: string;
        billingMonthLabel: string;
        franchiseeName: string;
    } | null>(null);
    const [pendingApprovals, setPendingApprovals] = useState<{
        totalPending: number;
        counts: {
            invoicePdf: number;
            exports: number;
            adminAccess: number;
            prospectingAreas: number;
        };
    } | null>(null);
    const { user, userProfile, isSuperAdmin } = useAuth();
    const router = useRouter();
    const pathname = usePathname();

    useEffect(() => {
        if (!user?.uid) return;

        const notificationsRef = collection(firestore, 'users', user.uid, 'notifications');
        const q = query(
            notificationsRef,
            orderBy('createdAt', 'desc'),
            limit(20)
        );

        const unsubscribe = onSnapshot(q, (snapshot) => {
            const fetched = snapshot.docs.map(doc => ({
                id: doc.id,
                ...doc.data()
            } as Notification));
            setNotifications(fetched);
        });

        return () => unsubscribe();
    }, [user?.uid]);

    // Check if logged-in franchisee has not yet completed mandatory monthly customer invoicing
    useEffect(() => {
        if (!userProfile || isSuperAdmin) {
            setPendingInvoicingAlert(null);
            return;
        }
        const roleLower = String(userProfile.activeRole || userProfile.role || '').toLowerCase();
        if (roleLower !== 'franchisee') {
            setPendingInvoicingAlert(null);
            return;
        }

        const linked = Array.isArray(userProfile.linkedFranchisees) ? userProfile.linkedFranchisees : [];
        const activeId = (userProfile as any).activeFranchiseeId || userProfile.franchiseeId;
        const matchedLinked = linked.find((f) => f?.franchiseeId === activeId) || linked[0];
        const franName = String(
            matchedLinked?.franchiseeName || userProfile.franchisee || ''
        ).trim();

        if (!franName) return;

        const now = new Date();
        const targetDate = now.getDate() <= 14 ? subMonths(now, 1) : now;
        const billingMonth = format(targetDate, 'yyyy-MM');
        const billingMonthLabel = format(targetDate, 'MMMM yyyy');

        let isMounted = true;
        fetch(
            `/api/invoices/complete-month?franchisee=${encodeURIComponent(
                franName
            )}&billingMonth=${encodeURIComponent(billingMonth)}`,
            { cache: 'no-store' }
        )
            .then((r) => (r.ok ? r.json() : null))
            .then((data) => {
                if (!isMounted || !data) return;
                if (!data.completed) {
                    setPendingInvoicingAlert({
                        billingMonth,
                        billingMonthLabel,
                        franchiseeName: franName,
                    });
                } else {
                    setPendingInvoicingAlert(null);
                }
            })
            .catch(() => {});

        return () => {
            isMounted = false;
        };
    }, [userProfile, isSuperAdmin, pathname, open]);

    // Check if logged-in manager/admin has unactioned approvals in their queue
    useEffect(() => {
        if (!user?.uid || !userProfile) {
            setPendingApprovals(null);
            return;
        }
        let isMounted = true;
        fetch(`/api/approvals/pending?requestorUid=${encodeURIComponent(user.uid)}`, {
            cache: 'no-store',
        })
            .then((r) => (r.ok ? r.json() : null))
            .then((data) => {
                if (!isMounted || !data?.success) return;
                if (data.isManagerOrAdmin && Number(data.totalPending) > 0) {
                    setPendingApprovals({
                        totalPending: Number(data.totalPending),
                        counts: data.counts || {
                            invoicePdf: 0,
                            exports: 0,
                            adminAccess: 0,
                            prospectingAreas: 0,
                        },
                    });
                } else {
                    setPendingApprovals(null);
                }
            })
            .catch(() => {});

        return () => {
            isMounted = false;
        };
    }, [user?.uid, userProfile, isSuperAdmin, pathname, open]);

    const unreadCount = useMemo(
        () =>
            notifications.filter((n) => !n.isRead).length +
            (pendingInvoicingAlert ? 1 : 0) +
            (pendingApprovals?.totalPending || 0),
        [notifications, pendingInvoicingAlert, pendingApprovals]
    );

    const handleMarkAsRead = async (id: string) => {
        if (!user?.uid) return;
        await markNotificationAsRead(user.uid, id);
    };

    const handleMarkAllAsRead = async () => {
        if (!user?.uid) return;
        await markAllNotificationsAsRead(user.uid);
    };

    const getTypeIcon = (type: string) => {
        switch (type) {
            case 'admin_broadcast': return <AlertTriangle className="h-4 w-4 text-amber-500" />;
            case 'invoicing_reminder':
            case 'invoicing_pending': return <Receipt className="h-4 w-4 text-amber-600" />;
            case 'call_sync': return <Phone className="h-4 w-4 text-blue-500" />;
            case 'transcript_sync': return <FileText className="h-4 w-4 text-green-500" />;
            case 'app_ticket_waiting': return <Clock className="h-4 w-4 text-amber-600 animate-pulse" />;
            case 'app_ticket_update': return <MessageSquare className="h-4 w-4 text-blue-500" />;
            case 'email_opened': return <MailCheck className="h-4 w-4 text-emerald-600" />;
            case 'approval_pending': return <ShieldCheck className="h-4 w-4 text-amber-600" />;
            case 'invoice_pdf_decision': return <FileText className="h-4 w-4 text-[#095c7b]" />;
            default: return <Info className="h-4 w-4 text-muted-foreground" />;
        }
    };

    return (
        <Popover open={open} onOpenChange={setOpen}>
            <PopoverTrigger asChild>
                <Button
                    variant="ghost"
                    size="icon"
                    aria-label={unreadCount > 0 ? `Notifications (${unreadCount} unread)` : "Notifications"}
                    className="relative h-8 w-8 rounded-full text-white/80 md:text-[#1A3D33]/80 hover:text-white md:hover:text-[#095c7b] hover:bg-white/10 md:hover:bg-[#1A3D33]/8 active:scale-[0.95] focus-visible:ring-2 focus-visible:ring-[#095c7b] transition-all duration-150"
                >
                    <Bell className={cn("h-[17px] w-[17px] transition-transform", unreadCount > 0 && "text-[#eaf143] md:text-[#095c7b]")} strokeWidth={2} aria-hidden="true" />
                    {unreadCount > 0 && (
                        <Badge 
                            variant="destructive" 
                            className="absolute -top-0.5 -right-0.5 h-4 min-w-4 px-1 text-[10px] font-bold flex items-center justify-center rounded-full border-2 border-[#095c7b] md:border-[#d0dfcd] animate-in zoom-in"
                        >
                            {unreadCount > 99 ? '99+' : unreadCount}
                        </Badge>
                    )}
                </Button>
            </PopoverTrigger>
            <PopoverContent className="w-80 p-0 overflow-hidden" align="end">
                <div className="flex items-center justify-between p-4 border-b bg-muted/30">
                    <h4 className="font-bold text-sm">Notifications</h4>
                    {unreadCount > 0 && (
                        <Button 
                            variant="ghost" 
                            size="sm" 
                            className="h-8 text-xs text-primary hover:text-primary/80"
                            onClick={handleMarkAllAsRead}
                        >
                            Mark all read
                        </Button>
                    )}
                </div>
                <ScrollArea className="h-80">
                    {pendingApprovals || pendingInvoicingAlert || notifications.length > 0 ? (
                        <div className="flex flex-col">
                            {pendingApprovals && pendingApprovals.totalPending > 0 && (
                                <div
                                    className="p-4 border-b border-amber-200 bg-amber-50/90 hover:bg-amber-100/80 transition-colors cursor-pointer relative"
                                    onClick={() => {
                                        router.push('/approvals');
                                        setOpen(false);
                                    }}
                                >
                                    <div className="absolute left-1 top-1/2 -translate-y-1/2 w-1 h-10 bg-[#095c7b] rounded-full" />
                                    <div className="flex items-start gap-3">
                                        <div className="mt-0.5 shrink-0 h-7 w-7 rounded-lg bg-[#095c7b]/10 text-[#095c7b] flex items-center justify-center">
                                            <ShieldCheck className="h-4 w-4" />
                                        </div>
                                        <div className="space-y-1 overflow-hidden">
                                            <div className="flex items-center gap-1.5">
                                                <Badge className="bg-[#095c7b] text-white hover:bg-[#095c7b] border-0 text-[9px] px-1.5 py-0 font-bold uppercase">
                                                    Action Required
                                                </Badge>
                                                <p className="text-xs font-extrabold text-slate-900 truncate">
                                                    {pendingApprovals.totalPending} Pending Approval{pendingApprovals.totalPending === 1 ? '' : 's'}
                                                </p>
                                            </div>
                                            <p className="text-xs text-slate-700 leading-normal">
                                                {[
                                                    pendingApprovals.counts.invoicePdf > 0 ? `${pendingApprovals.counts.invoicePdf} Invoice PDF` : null,
                                                    pendingApprovals.counts.exports > 0 ? `${pendingApprovals.counts.exports} Data Export` : null,
                                                    pendingApprovals.counts.adminAccess > 0 ? `${pendingApprovals.counts.adminAccess} Admin Access` : null,
                                                    pendingApprovals.counts.prospectingAreas > 0 ? `${pendingApprovals.counts.prospectingAreas} Territory` : null,
                                                ]
                                                    .filter(Boolean)
                                                    .join(' · ')}{' '}
                                                — click to review &amp; action.
                                            </p>
                                        </div>
                                    </div>
                                </div>
                            )}
                            {pendingInvoicingAlert && (
                                <div
                                    className="p-4 border-b border-amber-200 bg-amber-50/80 hover:bg-amber-100/80 transition-colors cursor-pointer relative"
                                    onClick={() => {
                                        router.push(
                                            `/admin/customer-invoicing?month=${encodeURIComponent(
                                                pendingInvoicingAlert.billingMonth
                                            )}&complete=true`
                                        );
                                        setOpen(false);
                                    }}
                                >
                                    <div className="absolute left-1 top-1/2 -translate-y-1/2 w-1 h-10 bg-amber-500 rounded-full" />
                                    <div className="flex items-start gap-3">
                                        <div className="mt-0.5 shrink-0 h-7 w-7 rounded-lg bg-amber-100 text-amber-700 flex items-center justify-center">
                                            <MailCheck className="h-4 w-4" />
                                        </div>
                                        <div className="space-y-1 overflow-hidden">
                                            <div className="flex items-center gap-1.5">
                                                <Badge className="bg-amber-500 text-white hover:bg-amber-500 border-0 text-[9px] px-1.5 py-0 font-bold uppercase">
                                                    Mandatory
                                                </Badge>
                                                <p className="text-xs font-extrabold text-amber-950 truncate">
                                                    Complete {pendingInvoicingAlert.billingMonthLabel} Invoicing
                                                </p>
                                            </div>
                                            <p className="text-xs text-amber-900 leading-normal">
                                                You have not yet marked {pendingInvoicingAlert.billingMonthLabel} customer invoicing as completed for{' '}
                                                <strong>{pendingInvoicingAlert.franchiseeName}</strong>. Click to complete &amp; notify Accounts.
                                            </p>
                                        </div>
                                    </div>
                                </div>
                            )}
                            {notifications.map((notif) => (
                                <div 
                                    key={notif.id} 
                                    className={cn(
                                        "p-4 border-b last:border-0 transition-colors cursor-pointer hover:bg-muted/50 relative",
                                        !notif.isRead && "bg-primary/5"
                                    )}
                                    onClick={() => {
                                        if (!notif.isRead) handleMarkAsRead(notif.id);
                                        if (notif.link) {
                                            router.push(notif.link);
                                            setOpen(false);
                                        } else if (notif.ticketId) {
                                            router.push(`/app-tickets?ticketId=${notif.ticketId}`);
                                            setOpen(false);
                                        }
                                    }}
                                >
                                    {!notif.isRead && <div className="absolute left-1 top-1/2 -translate-y-1/2 w-1 h-8 bg-primary rounded-full" />}
                                    <div className="flex items-start gap-3">
                                        <div className="mt-1 shrink-0">{getTypeIcon(notif.type)}</div>
                                        <div className="space-y-1 overflow-hidden">
                                            <p className="text-sm font-bold leading-tight truncate">{notif.title}</p>
                                            <p className="text-xs text-muted-foreground leading-normal whitespace-pre-wrap">{notif.message}</p>
                                            <p className="text-[10px] text-muted-foreground/70">
                                                {formatDistanceToNow(new Date(notif.createdAt))} ago
                                            </p>
                                        </div>
                                    </div>
                                </div>
                            ))}
                        </div>
                    ) : (
                        <div className="flex flex-col items-center justify-center h-full p-8 text-center text-muted-foreground">
                            <Info className="h-8 w-8 mb-2 opacity-20" />
                            <p className="text-sm italic">No recent notifications</p>
                        </div>
                    )}
                </ScrollArea>
                <div className="p-2 border-t bg-muted/10">
                    <Button variant="ghost" size="sm" className="w-full text-xs text-muted-foreground" asChild>
                        <Link href="/calls">View Activity History</Link>
                    </Button>
                </div>
            </PopoverContent>
        </Popover>
    );
}
