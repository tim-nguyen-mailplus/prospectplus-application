'use client';

import { useState, useEffect, useMemo } from 'react';
import { useRouter } from 'next/navigation';
import { Bell, Check, Trash2, Info, AlertTriangle, Phone, FileText, Send, Clock, MessageSquare, MailCheck } from 'lucide-react';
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
import { formatDistanceToNow } from 'date-fns';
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
    const { user } = useAuth();
    const router = useRouter();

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

    const unreadCount = useMemo(() => 
        notifications.filter(n => !n.isRead).length
    , [notifications]);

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
            case 'call_sync': return <Phone className="h-4 w-4 text-blue-500" />;
            case 'transcript_sync': return <FileText className="h-4 w-4 text-green-500" />;
            case 'app_ticket_waiting': return <Clock className="h-4 w-4 text-amber-600 animate-pulse" />;
            case 'app_ticket_update': return <MessageSquare className="h-4 w-4 text-blue-500" />;
            case 'email_opened': return <MailCheck className="h-4 w-4 text-emerald-600" />;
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
                    className="relative h-9 w-9 rounded-xl text-white/85 hover:text-white hover:bg-white/10 focus-visible:ring-2 focus-visible:ring-[#eaf143] transition-colors"
                >
                    <Bell className={cn("h-[18px] w-[18px] transition-transform", unreadCount > 0 && "text-[#eaf143]")} strokeWidth={2} aria-hidden="true" />
                    {unreadCount > 0 && (
                        <Badge 
                            variant="destructive" 
                            className="absolute -top-0.5 -right-0.5 h-4 min-w-4 px-1 text-[10px] font-bold flex items-center justify-center rounded-full border-2 border-[#095c7b] animate-in zoom-in"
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
                    {notifications.length > 0 ? (
                        <div className="flex flex-col">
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
