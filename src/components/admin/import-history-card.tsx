'use client';

import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { useAuth } from '@/hooks/use-auth';
import { useToast } from '@/hooks/use-toast';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from '@/components/ui/alert-dialog';
import { History, Loader2, RefreshCw, RotateCcw } from 'lucide-react';
import type { ImportLogEntry, ImportType } from '@/lib/import-revert-types';

interface ImportHistoryCardProps {
  importType: ImportType;
  title?: string;
  description?: string;
  /** Optional batchId from the most recent import in this session */
  activeBatchId?: string | null;
  /** Increment to force a history refresh */
  refreshTrigger?: number;
  /** Label for records in the confirmation dialog (e.g., "records", "invoices", "products") */
  itemLabel?: string;
  /** Optional callback after a batch is successfully reverted */
  onReverted?: (result: { batchId: string; revertedCount: number }) => void;
  /** Optional compact styling for dialogs */
  compact?: boolean;
}

export function ImportHistoryCard({
  importType,
  title = 'Recent Imports & Revert History',
  description = 'Each import saves a snapshot of created and modified records so you can revert it cleanly if needed.',
  activeBatchId = null,
  refreshTrigger = 0,
  itemLabel = 'records',
  onReverted,
  compact = false,
}: ImportHistoryCardProps) {
  const { user } = useAuth();
  const { toast } = useToast();

  const [logs, setLogs] = useState<ImportLogEntry[]>([]);
  const [isLoading, setIsLoading] = useState<boolean>(false);
  const [revertTarget, setRevertTarget] = useState<ImportLogEntry | null>(null);
  const [isReverting, setIsReverting] = useState<boolean>(false);

  const getAuthHeaders = useCallback(async () => {
    const token = await user?.getIdToken();
    return {
      'Content-Type': 'application/json',
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
    };
  }, [user]);

  const fetchHistory = useCallback(async () => {
    if (!user) return;
    setIsLoading(true);
    try {
      const headers = await getAuthHeaders();
      const res = await fetch(`/api/admin/imports/history?type=${encodeURIComponent(importType)}`, {
        headers,
      });
      const data = await res.json();
      if (data.success && Array.isArray(data.logs)) {
        setLogs(data.logs);
      }
    } catch (err) {
      console.error(`[ImportHistoryCard ${importType}] Failed to fetch history:`, err);
    } finally {
      setIsLoading(false);
    }
  }, [user, getAuthHeaders, importType]);

  useEffect(() => {
    fetchHistory();
  }, [fetchHistory, refreshTrigger, activeBatchId]);

  const activeBatchLog = useMemo(() => {
    if (!activeBatchId) return null;
    return logs.find((l) => l.id === activeBatchId) || null;
  }, [activeBatchId, logs]);

  const handleConfirmRevert = async () => {
    if (!revertTarget) return;
    setIsReverting(true);
    try {
      const headers = await getAuthHeaders();
      const res = await fetch('/api/admin/imports/revert', {
        method: 'POST',
        headers,
        body: JSON.stringify({
          importType,
          batchId: revertTarget.id,
        }),
      });
      const data = await res.json();
      if (!res.ok || !data.success) {
        throw new Error(data.message || 'Revert failed.');
      }

      toast({
        title: 'Import Reverted',
        description: `Deleted ${data.deletedCreatedCount} created and restored ${data.restoredUpdatedCount} updated ${itemLabel}.`,
      });
      const revertedId = revertTarget.id;
      setRevertTarget(null);
      await fetchHistory();
      onReverted?.({ batchId: revertedId, revertedCount: data.revertedCount });
    } catch (err: any) {
      toast({
        variant: 'destructive',
        title: 'Revert Failed',
        description: err?.message || 'Could not revert import batch.',
      });
    } finally {
      setIsReverting(false);
    }
  };

  return (
    <>
      <Card className={compact ? 'mt-3 border-slate-200' : 'mt-4'}>
        <CardHeader className={compact ? 'py-3 px-4' : 'pb-3'}>
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <CardTitle className="text-base flex items-center gap-2">
                <History className="h-4 w-4" /> {title}
              </CardTitle>
              <CardDescription className="text-xs mt-0.5">{description}</CardDescription>
            </div>
            <div className="flex items-center gap-2">
              {activeBatchLog && activeBatchLog.status === 'applied' && (
                <Button
                  type="button"
                  variant="destructive"
                  size="sm"
                  onClick={() => setRevertTarget(activeBatchLog)}
                >
                  <RotateCcw className="h-3.5 w-3.5 mr-1.5" /> Revert Last Import
                </Button>
              )}
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={fetchHistory}
                disabled={isLoading}
              >
                {isLoading ? (
                  <Loader2 className="h-3.5 w-3.5 animate-spin mr-1" />
                ) : (
                  <RefreshCw className="h-3.5 w-3.5 mr-1" />
                )}
                Refresh
              </Button>
            </div>
          </div>
        </CardHeader>
        <CardContent className={compact ? 'px-4 pb-3' : undefined}>
          {logs.length === 0 ? (
            <p className="text-sm text-muted-foreground py-3">
              {isLoading ? 'Loading import history...' : 'No recorded imports yet.'}
            </p>
          ) : (
            <div className="rounded-md border overflow-x-auto max-h-64 overflow-y-auto">
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead className="text-xs">Date</TableHead>
                    <TableHead className="text-xs">File</TableHead>
                    <TableHead className="text-xs">Imported By</TableHead>
                    <TableHead className="text-xs">Changes</TableHead>
                    <TableHead className="text-xs">Status</TableHead>
                    <TableHead className="text-xs text-right">Action</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {logs.map((log) => {
                    const created = log.summary?.created ?? 0;
                    const updated = log.summary?.updated ?? 0;
                    const opsCount = log.operationCount ?? created + updated;
                    return (
                      <TableRow key={log.id}>
                        <TableCell className="text-xs whitespace-nowrap">
                          {new Date(log.createdAt).toLocaleString()}
                        </TableCell>
                        <TableCell className="text-xs font-medium max-w-[180px] truncate" title={log.fileName}>
                          {log.fileName}
                        </TableCell>
                        <TableCell className="text-xs">{log.importedBy}</TableCell>
                        <TableCell className="text-xs whitespace-nowrap">
                          {created > 0 || updated > 0 ? (
                            <>
                              <span className="text-emerald-700 font-medium">+{created}</span>
                              {' / '}
                              <span className="text-blue-700 font-medium">~{updated}</span>
                              {opsCount > created + updated && (
                                <span className="text-muted-foreground ml-1">({opsCount} docs)</span>
                              )}
                            </>
                          ) : (
                            <span className="text-muted-foreground">{opsCount} doc(s)</span>
                          )}
                        </TableCell>
                        <TableCell className="text-xs">
                          {log.status === 'reverted' ? (
                            <Badge variant="secondary">Reverted</Badge>
                          ) : (
                            <Badge variant="outline" className="bg-emerald-50 text-emerald-700 border-emerald-200">
                              Applied
                            </Badge>
                          )}
                        </TableCell>
                        <TableCell className="text-right">
                          {log.status === 'applied' ? (
                            <Button
                              type="button"
                              variant="outline"
                              size="sm"
                              className="text-destructive border-destructive/30 hover:bg-destructive/10 h-7 text-xs"
                              onClick={() => setRevertTarget(log)}
                            >
                              <RotateCcw className="h-3 w-3 mr-1" /> Revert
                            </Button>
                          ) : (
                            <span className="text-xs text-muted-foreground">
                              {log.revertedAt
                                ? `Reverted ${new Date(log.revertedAt).toLocaleDateString()}`
                                : 'Reverted'}
                            </span>
                          )}
                        </TableCell>
                      </TableRow>
                    );
                  })}
                </TableBody>
              </Table>
            </div>
          )}
        </CardContent>
      </Card>

      <AlertDialog
        open={Boolean(revertTarget)}
        onOpenChange={(open) => {
          if (!open && !isReverting) setRevertTarget(null);
        }}
      >
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Revert Import Batch?</AlertDialogTitle>
            <AlertDialogDescription>
              This will undo all changes recorded for <strong>{revertTarget?.fileName}</strong>:
              <br />• Delete newly created documents and restore modified documents to their exact pre-import state
              <br />• Total recorded document operations: <strong>{revertTarget?.operationCount ?? 0}</strong>
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel disabled={isReverting}>Cancel</AlertDialogCancel>
            <AlertDialogAction
              onClick={(e) => {
                e.preventDefault();
                handleConfirmRevert();
              }}
              disabled={isReverting}
              className="bg-destructive text-destructive-foreground hover:bg-destructive/90"
            >
              {isReverting ? 'Reverting...' : 'Yes, Revert Import'}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </>
  );
}
