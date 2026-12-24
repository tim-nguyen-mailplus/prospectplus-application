
'use client';

import { useEffect, useRef, useState } from 'react';
import { useAuth } from '@/hooks/use-auth';
import { useToast } from '@/hooks/use-toast';
import { ToastAction } from '@/components/ui/toast';
import { firestore } from '@/lib/firebase';
import { collection, query, where, onSnapshot, orderBy, limit } from 'firebase/firestore';
import {
    Resolve8x8MissedCallDialog,
    type MissedCallAlertPayload,
} from '@/components/calls/resolve-8x8-missed-call-dialog';

/**
 * Real-time listener that displays a pop-up toast when a new notification is added.
 * Optimized to only toast notifications created within the current user session,
 * and surfaces a 1-click "Call Back & Resolve" action for 8x8 missed-call alerts.
 */
export function CallNotificationListener() {
    const { user } = useAuth();
    const { toast } = useToast();
    const lastToastId = useRef<string | null>(null);
    const sessionStartTime = useRef<string>(new Date().toISOString());
    const [activeMissedCall, setActiveMissedCall] = useState<MissedCallAlertPayload | null>(null);

    useEffect(() => {
        if (!user?.uid) return;

        console.log("[Notification Listener] Subscribing to user notifications:", user.uid);

        const notificationsRef = collection(firestore, 'users', user.uid, 'notifications');
        
        // Listen for any unread notifications
        const q = query(
            notificationsRef, 
            where('isRead', '==', false),
            orderBy('createdAt', 'desc'),
            limit(10)
        );

        const unsubscribe = onSnapshot(q, (snapshot) => {
            if (snapshot.empty) return;

            snapshot.docChanges().forEach((change) => {
                if (change.type === 'added') {
                    const data = change.doc.data();
                    const id = change.doc.id;

                    // Only trigger a toast if:
                    // 1. We haven't toasted this ID already in this session
                    // 2. The notification was created AFTER the user loaded the app (session started)
                    if (lastToastId.current === id || data.createdAt <= sessionStartTime.current) {
                        return;
                    }

                    lastToastId.current = id;

                    const isMissedCall = data.type === 'missed_call' && Boolean(data.phoneNumber);

                    toast({
                        title: data.title || "New Alert",
                        description: data.message,
                        variant: isMissedCall ? 'destructive' : 'default',
                        ...(isMissedCall
                            ? {
                                action: (
                                    <ToastAction
                                        altText="Call Back & Resolve"
                                        onClick={() =>
                                            setActiveMissedCall({
                                                notificationId: id,
                                                callId: data.callId,
                                                phoneNumber: data.phoneNumber,
                                                recordId: data.recordId,
                                                recordCollection: data.recordCollection,
                                                recordName: data.recordName,
                                                activityDocPath: data.activityDocPath,
                                                taskPath: data.taskPath,
                                                href: data.href,
                                                createdAt: data.createdAt,
                                            })
                                        }
                                    >
                                        Call Back &amp; Resolve
                                    </ToastAction>
                                ),
                            }
                            : {}),
                    });
                }
            });
        }, (error) => {
            if (error.code === 'failed-precondition') {
                console.warn("[Notification Listener] Firestore index required. Visit console to enable.");
            } else {
                console.error("[Notification Listener] Subscription error:", error);
            }
        });

        return () => unsubscribe();
    }, [user?.uid, toast]);

    return (
        <Resolve8x8MissedCallDialog
            missedCall={activeMissedCall}
            isOpen={Boolean(activeMissedCall)}
            onClose={() => setActiveMissedCall(null)}
        />
    );
}
