"use client";

import { useExportAccess } from '@/hooks/use-export-access';
import { ExportRestrictedBanner, ExportRequestDialog } from '@/components/shared/export-request-dialog';

import {
  Card,
  CardContent,
  CardHeader,
  CardTitle,
} from '@/components/ui/card';
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { SearchableSelect } from '@/components/ui/searchable-select';
import { DateRangePicker } from '@/components/ui/date-range-picker';
import { Input } from '@/components/ui/input';
import type { Task, UserProfile } from '@/lib/types';
import { useEffect, useState, useMemo, useCallback } from 'react';
import { useRouter } from 'next/navigation';
import { useAuth } from '@/hooks/use-auth';
import { useStagedFilters } from '@/hooks/use-staged-filters';
import { ApplyFiltersButton, onFilterKeyDown } from '@/components/ui/apply-filters-button';
import { Loader, FullScreenLoader } from '@/components/ui/loader';
import { Button } from '@/components/ui/button';
import {
  Trash2,
  AlertCircle,
  CheckCircle2,
  Clock,
  Pencil,
  Users,
  Calendar as CalendarIcon,
  RefreshCw,
  Search,
  CheckSquare,
  ListTodo,
  Download,
  BellOff,
} from 'lucide-react';
import { useToast } from '@/hooks/use-toast';
import { updateTaskCompletion, deleteTaskFromLead, getAllUsers, getAllUserTasks, snoozeTaskInLead, clearTaskSnoozeInLead } from '@/services/firebase';
import { Checkbox } from '@/components/ui/checkbox';
import {
  format,
  isPast,
  isToday,
  startOfMonth,
  endOfMonth,
  startOfWeek,
  endOfWeek,
  startOfDay,
  endOfDay,
  subMonths,
  addDays,
} from 'date-fns';
import Link from 'next/link';
import { Badge } from '@/components/ui/badge';
import { Accordion, AccordionContent, AccordionItem, AccordionTrigger } from '@/components/ui/accordion';
import { EditTaskDialog } from '@/components/edit-task-dialog';
import { TaskSnoozePopover, isTaskSnoozed } from '@/components/task-snooze-popover';

type UserTask = Task & { leadId: string; leadName: string };

type TimeFramePreset = 'this_month' | 'today' | 'this_week' | 'next_30_days' | 'last_month' | 'all_time' | 'custom';

interface TasksClientPageProps {
  initialTasks: UserTask[];
  initialUser?: string;
}

export default function TasksClientPage({ initialTasks, initialUser }: TasksClientPageProps) {
  const exportAccess = useExportAccess('tasks', 'Tasks');
  const [tasks, setTasks] = useState<UserTask[]>(initialTasks);
  const [loading, setLoading] = useState(false);
  const [editingTask, setEditingTask] = useState<UserTask | null>(null);
  const [isEditTaskOpen, setIsEditTaskOpen] = useState(false);

  // Admin filter states
  const [usersList, setUsersList] = useState<UserProfile[]>([]);
  const {
    draftFilters,
    appliedFilters,
    updateDraftFilter,
    applyFilters,
    resetFilters,
    hasUnappliedFilters,
    hasActiveFilters,
  } = useStagedFilters({
    selectedUser: 'all',
    timeFrame: 'this_month' as TimeFramePreset,
    customStartDate: format(startOfMonth(new Date()), 'yyyy-MM-dd'),
    customEndDate: format(endOfMonth(new Date()), 'yyyy-MM-dd'),
    searchQuery: '',
  });

  const router = useRouter();
  const { user, userProfile, isSuperAdmin, loading: authLoading } = useAuth();
  const { toast } = useToast();

  const isAdmin = Boolean(
    isSuperAdmin ||
    userProfile?.role === 'admin' ||
    userProfile?.activeRole === 'admin' ||
    (userProfile?.role as string)?.toLowerCase() === 'superadmin' ||
    (userProfile?.activeRole as string)?.toLowerCase() === 'superadmin'
  );

  const currentUserName = userProfile?.displayName || user?.displayName || '';

  // Calculate actual Date Range based on selected preset
  const { startDateISO, endDateISO, dateRangeLabel } = useMemo(() => {
    const now = new Date();
    let start: Date | null = null;
    let end: Date | null = null;
    let label = '';

    switch (appliedFilters.timeFrame) {
      case 'this_month':
        start = startOfMonth(now);
        end = endOfMonth(now);
        label = `This Month (${format(start, 'd MMM')} – ${format(end, 'd MMM yyyy')})`;
        break;
      case 'today':
        start = startOfDay(now);
        end = endOfDay(now);
        label = `Today (${format(now, 'd MMM yyyy')})`;
        break;
      case 'this_week':
        start = startOfWeek(now, { weekStartsOn: 1 });
        end = endOfWeek(now, { weekStartsOn: 1 });
        label = `This Week (${format(start, 'd MMM')} – ${format(end, 'd MMM yyyy')})`;
        break;
      case 'next_30_days':
        start = startOfDay(now);
        end = endOfDay(addDays(now, 30));
        label = `Next 30 Days (${format(start, 'd MMM')} – ${format(end, 'd MMM yyyy')})`;
        break;
      case 'last_month':
        start = startOfMonth(subMonths(now, 1));
        end = endOfMonth(subMonths(now, 1));
        label = `Last Month (${format(start, 'd MMM')} – ${format(end, 'd MMM yyyy')})`;
        break;
      case 'all_time':
        start = null;
        end = null;
        label = 'All Time';
        break;
      case 'custom':
        start = appliedFilters.customStartDate ? startOfDay(new Date(appliedFilters.customStartDate)) : null;
        end = appliedFilters.customEndDate ? endOfDay(new Date(appliedFilters.customEndDate)) : null;
        label = start && end
          ? `Custom (${format(start, 'd MMM yyyy')} – ${format(end, 'd MMM yyyy')})`
          : 'Custom Range';
        break;
    }

    return {
      startDateISO: start ? start.toISOString() : undefined,
      endDateISO: end ? end.toISOString() : undefined,
      dateRangeLabel: label,
    };
  }, [appliedFilters.timeFrame, appliedFilters.customStartDate, appliedFilters.customEndDate]);

  // Load team users list for admins
  useEffect(() => {
    if (isAdmin) {
      getAllUsers()
        .then((users) => {
          const validUsers = users
            .filter((u) => u.displayName && u.displayName.trim() !== '')
            .sort((a, b) => (a.displayName || '').localeCompare(b.displayName || ''));
          setUsersList(validUsers);
        })
        .catch((err) => console.error('Failed to load users for task filter:', err));
    }
  }, [isAdmin]);

  // Set initial selected user
  useEffect(() => {
    if (!isAdmin && currentUserName) {
      applyFilters((prev) => ({ ...prev, selectedUser: currentUserName }));
    } else if (isAdmin && initialUser) {
      applyFilters((prev) => ({ ...prev, selectedUser: initialUser }));
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isAdmin, currentUserName, initialUser]);

  // Fetch tasks when applied user or date filters change
  const fetchFilteredTasks = useCallback(async () => {
    if (authLoading) return;
    setLoading(true);
    try {
      const targetUser = isAdmin ? appliedFilters.selectedUser : currentUserName;
      const options = {
        startDate: startDateISO,
        endDate: endDateISO,
      };

      const fetched = await getAllUserTasks(targetUser, options);
      setTasks(fetched);
    } catch (err) {
      console.error('Error fetching filtered tasks:', err);
      toast({ variant: 'destructive', title: 'Error', description: 'Failed to refresh tasks.' });
    } finally {
      setLoading(false);
    }
  }, [isAdmin, appliedFilters.selectedUser, currentUserName, startDateISO, endDateISO, authLoading, toast]);

  useEffect(() => {
    fetchFilteredTasks();
  }, [fetchFilteredTasks]);

  useEffect(() => {
    if (!user && !authLoading) {
      router.push('/signin');
    }
  }, [user, authLoading, router]);

  // Client-side text search filter
  const filteredTasks = useMemo(() => {
    if (!appliedFilters.searchQuery.trim()) return tasks;
    const q = appliedFilters.searchQuery.toLowerCase().trim();
    return tasks.filter((t) => {
      const titleMatch = t.title?.toLowerCase().includes(q);
      const leadMatch = t.leadName?.toLowerCase().includes(q);
      const authorMatch = t.author?.toLowerCase().includes(q);
      const assignedMatch = (t as any).dialerAssigned?.toLowerCase().includes(q);
      return titleMatch || leadMatch || authorMatch || assignedMatch;
    });
  }, [tasks, appliedFilters.searchQuery]);

  // Categorize into Overdue, Upcoming, Snoozed, Completed
  const { overdue, upcoming, snoozed, completed } = useMemo(() => {
    const overdue: UserTask[] = [];
    const upcoming: UserTask[] = [];
    const snoozed: UserTask[] = [];
    const completed: UserTask[] = [];

    filteredTasks.forEach((task) => {
      if (task.isCompleted) {
        completed.push(task);
      } else if (isTaskSnoozed(task)) {
        snoozed.push(task);
      } else if (isPast(new Date(task.dueDate)) && !isToday(new Date(task.dueDate))) {
        overdue.push(task);
      } else {
        upcoming.push(task);
      }
    });

    overdue.sort((a, b) => new Date(a.dueDate).getTime() - new Date(b.dueDate).getTime());
    upcoming.sort((a, b) => new Date(a.dueDate).getTime() - new Date(b.dueDate).getTime());
    snoozed.sort(
      (a, b) =>
        new Date(a.snoozedUntil || a.dueDate).getTime() -
        new Date(b.snoozedUntil || b.dueDate).getTime()
    );
    completed.sort(
      (a, b) => new Date(b.completedAt || 0).getTime() - new Date(a.createdAt).getTime()
    );

    return { overdue, upcoming, snoozed, completed };
  }, [filteredTasks]);

  const exportToCSV = () => {
    if (filteredTasks.length === 0) {
      toast({ title: 'No Data', description: 'No tasks to export for the selected filter.' });
      return;
    }
    const grant = exportAccess.getApprovedGrant('Tasks CSV');
    if (!exportAccess.canExport && !grant) {
      exportAccess.openExportRequest('Tasks CSV', `${filteredTasks.length} tasks`);
      return;
    }

    const headers = [
      'Task Title',
      'Lead / Company Name',
      'Lead ID',
      'Status',
      'Due Date (Sydney)',
      'Assigned To',
      'Created By',
      'Created Date',
      'Completed Date',
      'Duration (Minutes)',
      'Outlook Synced'
    ];

    const rows = filteredTasks.map((t) => {
      let status = 'Upcoming';
      if (t.isCompleted) {
        status = 'Completed';
      } else if (isTaskSnoozed(t)) {
        status = `Snoozed until ${format(new Date(t.snoozedUntil!), 'yyyy-MM-dd HH:mm')}`;
      } else if (isPast(new Date(t.dueDate)) && !isToday(new Date(t.dueDate))) {
        status = 'Overdue';
      } else if (isToday(new Date(t.dueDate))) {
        status = 'Due Today';
      }

      const dueDateFormatted = t.dueDate ? format(new Date(t.dueDate), 'yyyy-MM-dd HH:mm:ss') : '';
      const createdAtFormatted = t.createdAt ? format(new Date(t.createdAt), 'yyyy-MM-dd HH:mm:ss') : '';
      const completedAtFormatted = t.completedAt ? format(new Date(t.completedAt), 'yyyy-MM-dd HH:mm:ss') : '';

      return [
        t.title || '',
        t.leadName || '',
        t.leadId || '',
        status,
        dueDateFormatted,
        (t as any).dialerAssigned || '',
        t.author || '',
        createdAtFormatted,
        completedAtFormatted,
        t.durationMinutes ? String(t.durationMinutes) : '',
        t.outlookEventId ? 'Yes' : 'No'
      ];
    });

    const csvContent = [
      headers.join(','),
      ...rows.map((row) => row.map((val) => `"${String(val ?? '').replace(/"/g, '""')}"`).join(','))
    ].join('\n');

    const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8;' });
    const link = document.createElement('a');
    link.href = URL.createObjectURL(blob);
    const userSuffix = appliedFilters.selectedUser && appliedFilters.selectedUser !== 'all' ? `_${appliedFilters.selectedUser.replace(/\s+/g, '_')}` : '_all_users';
    const dateSuffix = format(new Date(), 'yyyyMMdd_HHmm');
    link.setAttribute('download', `tasks_export${userSuffix}_${dateSuffix}.csv`);
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    toast({ title: 'Export Generated', description: `Exported ${filteredTasks.length} task(s) to CSV.` });
  };

  const handleToggleTask = async (task: UserTask, isCompleted: boolean) => {
    try {
      await updateTaskCompletion(task.leadId, task.id, isCompleted);
      setTasks((prev) =>
        prev.map((t) =>
          t.id === task.id
            ? { ...t, isCompleted, completedAt: isCompleted ? new Date().toISOString() : undefined }
            : t
        )
      );
      toast({
        title: 'Success',
        description: `Task marked as ${isCompleted ? 'complete' : 'incomplete'}.`,
      });
    } catch (error) {
      console.error('Failed to update task:', error);
      toast({ variant: 'destructive', title: 'Error', description: 'Failed to update task.' });
    }
  };

  const handleDeleteTask = async (task: UserTask) => {
    try {
      await deleteTaskFromLead(task.leadId, task.id);

      // Delete from Outlook if synced
      const userEmail = userProfile?.email || user?.email || '';
      const userId = userProfile?.uid || user?.uid || '';
      if (userId && userEmail && task.outlookEventId) {
        fetch('/api/tasks/outlook-sync', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            action: 'delete',
            userId,
            userEmail,
            outlookEventId: task.outlookEventId,
          }),
        }).catch((e) => console.error('Failed to delete Outlook event:', e));
      }

      setTasks((prev) => prev.filter((t) => t.id !== task.id));
      toast({ title: 'Success', description: 'Task deleted successfully.' });
    } catch (error) {
      console.error('Failed to delete task:', error);
      toast({ variant: 'destructive', title: 'Error', description: 'Failed to delete task.' });
    }
  };

  const handleTaskUpdatedInPage = (updatedTask: Task) => {
    setTasks((prev) =>
      prev.map((t) => (t.id === updatedTask.id ? ({ ...t, ...updatedTask } as UserTask) : t))
    );
  };

  const handleSnoozeTask = async (task: UserTask, snoozedUntil: string) => {
    try {
      const meta = await snoozeTaskInLead(task.leadId, task.id, snoozedUntil, currentUserName || undefined);
      setTasks((prev) =>
        prev.map((t) => (t.id === task.id ? { ...t, ...meta } : t))
      );
      toast({
        title: 'Task Snoozed',
        description: `Snoozed "${task.title}" until ${format(new Date(snoozedUntil), 'PP p')}.`,
      });
    } catch (error) {
      console.error('Failed to snooze task:', error);
      toast({ variant: 'destructive', title: 'Error', description: 'Failed to snooze task.' });
    }
  };

  const handleClearSnoozeTask = async (task: UserTask) => {
    try {
      await clearTaskSnoozeInLead(task.leadId, task.id);
      setTasks((prev) =>
        prev.map((t) =>
          t.id === task.id
            ? { ...t, snoozedUntil: undefined, snoozedAt: undefined, snoozedBy: undefined }
            : t
        )
      );
      toast({
        title: 'Snooze Cleared',
        description: `Reminder "${task.title}" is active again.`,
      });
    } catch (error) {
      console.error('Failed to clear snooze:', error);
      toast({ variant: 'destructive', title: 'Error', description: 'Failed to clear snooze.' });
    }
  };

  const renderTaskRow = (task: UserTask) => (
    <TableRow key={task.id} className="hover:bg-slate-50/80 transition-colors">
      <TableCell className="w-12">
        <Checkbox
          checked={task.isCompleted}
          onCheckedChange={(checked) => handleToggleTask(task, !!checked)}
          aria-label={`Mark task "${task.title}" as ${task.isCompleted ? 'incomplete' : 'complete'}`}
        />
      </TableCell>
      <TableCell>
        <p className={`font-medium ${task.isCompleted ? 'line-through text-muted-foreground' : 'text-slate-900'}`}>
          {task.title}
        </p>
      </TableCell>
      <TableCell>
        <Button variant="link" asChild className="p-0 h-auto font-semibold text-[#095c7b] hover:underline">
          <Link href={`/leads/${task.leadId}`}>{task.leadName || 'View Lead'}</Link>
        </Button>
      </TableCell>
      <TableCell>
        <div className="flex flex-col items-start gap-1">
          <Badge
            variant={
              task.isCompleted
                ? 'outline'
                : isTaskSnoozed(task)
                  ? 'secondary'
                  : isPast(new Date(task.dueDate)) && !isToday(new Date(task.dueDate))
                    ? 'destructive'
                    : 'secondary'
            }
            className={
              task.isCompleted
                ? 'bg-emerald-50 text-emerald-700 border-emerald-200'
                : isTaskSnoozed(task)
                  ? 'bg-amber-50 text-amber-800 border-amber-200 font-medium'
                  : isPast(new Date(task.dueDate)) && !isToday(new Date(task.dueDate))
                    ? 'bg-rose-100 text-rose-800 border-rose-200 font-semibold'
                    : isToday(new Date(task.dueDate))
                      ? 'bg-amber-100 text-amber-900 border-amber-300 font-semibold'
                      : 'bg-sky-50 text-sky-800 border-sky-200'
            }
          >
            {format(new Date(task.dueDate), 'PP p')}
          </Badge>
          {isTaskSnoozed(task) && task.snoozedUntil && (
            <span className="text-[11px] font-medium text-amber-700 flex items-center gap-1">
              <BellOff className="h-3 w-3" />
              Snoozed until {format(new Date(task.snoozedUntil), 'PP p')}
            </span>
          )}
        </div>
      </TableCell>
      <TableCell>
        <p className="text-xs text-muted-foreground">
          {(task as any).dialerAssigned ? (
            <span className="font-medium text-slate-700">{(task as any).dialerAssigned}</span>
          ) : (
            task.author || 'Unassigned'
          )}
        </p>
      </TableCell>
      <TableCell className="text-right">
        <div className="flex items-center justify-end gap-1">
          {!task.isCompleted && (
            <TaskSnoozePopover
              task={task}
              onSnooze={(until) => handleSnoozeTask(task, until)}
              onClearSnooze={() => handleClearSnoozeTask(task)}
            />
          )}
          <Button
            variant="ghost"
            size="icon"
            onClick={() => {
              setEditingTask(task);
              setIsEditTaskOpen(true);
            }}
            title="Edit task"
          >
            <Pencil className="h-4 w-4 text-muted-foreground hover:text-foreground" />
            <span className="sr-only">Edit task</span>
          </Button>
          <Button
            variant="ghost"
            size="icon"
            onClick={() => handleDeleteTask(task)}
            title="Delete task"
          >
            <Trash2 className="h-4 w-4 text-muted-foreground hover:text-destructive" />
            <span className="sr-only">Delete task</span>
          </Button>
        </div>
      </TableCell>
    </TableRow>
  );

  const TaskTable = ({ tasksList }: { tasksList: UserTask[] }) => (
    <Table>
      <TableHeader>
        <TableRow className="bg-slate-50/50">
          <TableHead className="w-12"></TableHead>
          <TableHead className="font-semibold text-slate-700">Task</TableHead>
          <TableHead className="font-semibold text-slate-700">Lead / Customer</TableHead>
          <TableHead className="font-semibold text-slate-700">Due Date</TableHead>
          <TableHead className="font-semibold text-slate-700">Assigned To</TableHead>
          <TableHead className="text-right font-semibold text-slate-700">Actions</TableHead>
        </TableRow>
      </TableHeader>
      <TableBody>
        {tasksList.length > 0 ? (
          tasksList.map(renderTaskRow)
        ) : (
          <TableRow>
            <TableCell colSpan={6} className="text-center h-28 text-muted-foreground">
              No tasks found in this section for the selected filters.
            </TableCell>
          </TableRow>
        )}
      </TableBody>
    </Table>
  );

  if (authLoading || loading) {
    return <FullScreenLoader message="Loading tasks & reminders..." />;
  }

  return (
    <div className="flex flex-col gap-6">
      {/* HEADER & CONTROLS */}
      <div className="flex flex-col md:flex-row md:items-end justify-between gap-4 pt-1 pb-4 border-b border-[#1A3D33]/10">
        <div>
          <h1 className="text-3xl sm:text-4xl leading-tight font-normal tracking-[-0.02em] text-[#1A3D33]">
            {isAdmin ? 'Tasks & Reminders Management' : 'My Tasks'}
          </h1>
          <p className="text-sm text-[#2A4E43] mt-1.5 max-w-2xl">
            Manage, schedule, and complete reminders across all customer accounts.
          </p>
        </div>

        {/* STATS OVERVIEW */}
        <div className="flex items-center gap-2 flex-wrap">
          <Badge variant="outline" className="px-3 py-1 bg-slate-50 text-slate-700 border-slate-200 font-medium">
            Total: <strong className="ml-1 text-slate-900">{filteredTasks.length}</strong>
          </Badge>
          <Badge variant="outline" className="px-3 py-1 bg-rose-50 text-rose-700 border-rose-200 font-medium">
            Overdue: <strong className="ml-1 text-rose-900">{overdue.length}</strong>
          </Badge>
          <Badge variant="outline" className="px-3 py-1 bg-sky-50 text-sky-700 border-sky-200 font-medium">
            Upcoming: <strong className="ml-1 text-sky-900">{upcoming.length}</strong>
          </Badge>
          <Badge variant="outline" className="px-3 py-1 bg-amber-50 text-amber-700 border-amber-200 font-medium">
            Snoozed: <strong className="ml-1 text-amber-900">{snoozed.length}</strong>
          </Badge>
          <Badge variant="outline" className="px-3 py-1 bg-emerald-50 text-emerald-700 border-emerald-200 font-medium">
            Completed: <strong className="ml-1 text-emerald-900">{completed.length}</strong>
          </Badge>
        </div>
      </div>

      {/* FILTER CONTROLS BAR */}
      <div className="bg-white p-4 rounded-xl border border-slate-200 shadow-sm space-y-4">
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
          {/* USER FILTER (Admins & Superadmins) */}
          {isAdmin ? (
            <div className="space-y-1.5">
              <label className="text-xs font-semibold text-slate-600 flex items-center gap-1.5">
                <Users className="h-3.5 w-3.5 text-[#095c7b]" />
                Filter by User
              </label>
              <SearchableSelect
                value={draftFilters.selectedUser}
                onValueChange={(val) => updateDraftFilter('selectedUser', val)}
                placeholder="Select user..."
                searchPlaceholder="Search team members..."
                options={[
                  { value: "all", label: "👥 All Team Members (All Users)" },
                  ...usersList.map((u) => ({
                    value: u.displayName || u.email || u.uid,
                    label: `👤 ${u.displayName || u.email}`,
                  }))
                ]}
                triggerClassName="w-full h-9 bg-slate-50/50 border-slate-300"
              />
            </div>
          ) : (
            <div className="space-y-1.5">
              <label className="text-xs font-semibold text-slate-600 flex items-center gap-1.5">
                <Users className="h-3.5 w-3.5 text-[#095c7b]" />
                Assigned User
              </label>
              <div className="h-9 px-3 flex items-center bg-slate-100 border border-slate-200 rounded-md text-sm text-slate-700 font-medium">
                {currentUserName || 'Current User'}
              </div>
            </div>
          )}

          {/* TIME FRAME FILTER */}
          <div className="space-y-1.5">
            <label className="text-xs font-semibold text-slate-600 flex items-center gap-1.5">
              <CalendarIcon className="h-3.5 w-3.5 text-[#095c7b]" />
              Time Frame
            </label>
            <SearchableSelect
              value={draftFilters.timeFrame}
              onValueChange={(v) => updateDraftFilter('timeFrame', v as TimeFramePreset)}
              placeholder="Select period..."
              searchPlaceholder="Search time frames..."
              options={[
                { value: "this_month", label: "📅 This Month (Default)" },
                { value: "today", label: "⏰ Today" },
                { value: "this_week", label: "🗓️ This Week" },
                { value: "next_30_days", label: "⏩ Next 30 Days" },
                { value: "last_month", label: "⏪ Last Month" },
                { value: "all_time", label: "🌐 All Time" },
                { value: "custom", label: "⚙️ Custom Date Range..." },
              ]}
              triggerClassName="w-full h-9 bg-slate-50/50 border-slate-300 font-medium"
            />
          </div>

          {/* SEARCH FILTER */}
          <div className="space-y-1.5">
            <label className="text-xs font-semibold text-slate-600 flex items-center gap-1.5">
              <Search className="h-3.5 w-3.5 text-[#095c7b]" />
              Quick Search
            </label>
            <div className="relative">
              <Input
                placeholder="Filter by title, company, lead..."
                value={draftFilters.searchQuery}
                onChange={(e) => updateDraftFilter('searchQuery', e.target.value)}
                onKeyDown={(e) => onFilterKeyDown(e, () => applyFilters())}
                className="h-9 pr-8 bg-slate-50/50 border-slate-300"
              />
              {draftFilters.searchQuery && (
                <button
                  onClick={() => updateDraftFilter('searchQuery', '')}
                  className="absolute right-2.5 top-1/2 -translate-y-1/2 text-xs text-muted-foreground hover:text-foreground"
                >
                  ✕
                </button>
              )}
            </div>
          </div>

          {/* ACTIONS / APPLY, REFRESH & EXPORT */}
          <div className="space-y-1.5 flex flex-col justify-end">
            <div className="flex flex-wrap items-center gap-2">
              <ApplyFiltersButton
                onApply={() => applyFilters()}
                onReset={() => resetFilters()}
                hasUnappliedFilters={hasUnappliedFilters}
                hasActiveFilters={hasActiveFilters}
                isLoading={loading}
              />
              <Button
                variant="outline"
                size="sm"
                className="h-9 border-slate-300 hover:bg-slate-50 flex items-center justify-center gap-1.5 font-medium text-slate-700"
                onClick={fetchFilteredTasks}
                disabled={loading}
                title="Refresh current tasks"
              >
                <RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin text-[#095c7b]' : ''}`} />
                <span>{loading ? 'Refreshing...' : 'Refresh'}</span>
              </Button>
              <Button
                size="sm"
                className="h-9 bg-[#095c7b] hover:bg-[#053647] text-white flex items-center justify-center gap-1.5 font-medium shadow-sm"
                onClick={exportToCSV}
                disabled={loading || filteredTasks.length === 0}
                title="Export filtered tasks to CSV"
              >
                <Download className="h-3.5 w-3.5" />
                <span>Export CSV</span>
              </Button>
            </div>
          </div>
        </div>

        {/* CUSTOM DATE RANGE PICKER (If Custom selected) */}
        {draftFilters.timeFrame === 'custom' && (
          <div className="pt-3 border-t border-slate-100 flex items-center gap-3 bg-slate-50/80 p-3 rounded-lg max-w-sm">
            <span className="text-xs font-semibold text-slate-600 shrink-0">Custom Range:</span>
            <DateRangePicker
              value={{
                from: draftFilters.customStartDate ? new Date(draftFilters.customStartDate) : undefined,
                to: draftFilters.customEndDate ? new Date(draftFilters.customEndDate) : undefined,
              }}
              onChange={(range) => {
                updateDraftFilter('customStartDate', range?.from ? format(range.from, 'yyyy-MM-dd') : '')
                updateDraftFilter('customEndDate', range?.to ? format(range.to, 'yyyy-MM-dd') : '')
              }}
              placeholder="Select custom dates..."
            />
          </div>
        )}

        {/* ACTIVE FILTER SUMMARY LABEL */}
        <div className="flex items-center justify-between text-xs text-muted-foreground pt-1">
          <div className="flex items-center gap-2">
            <span>Active Range:</span>
            <Badge variant="secondary" className="bg-[#095c7b]/10 text-[#095c7b] border-none font-semibold">
              {dateRangeLabel}
            </Badge>
            {isAdmin && appliedFilters.selectedUser !== 'all' && (
              <Badge variant="secondary" className="bg-purple-100 text-purple-800 border-none font-semibold">
                👤 {appliedFilters.selectedUser}
              </Badge>
            )}
          </div>
          <div>
            Showing <strong>{filteredTasks.length}</strong> tasks
          </div>
        </div>
      </div>

      {/* TASKS ACCORDION CONTENT */}
      {loading ? (
        <div className="flex h-64 w-full items-center justify-center flex-col gap-3 bg-white rounded-xl border border-slate-200">
          <Loader />
          <p className="text-xs text-muted-foreground animate-pulse">Loading filtered tasks...</p>
        </div>
      ) : (
        <Accordion type="multiple" defaultValue={['overdue', 'upcoming']} className="w-full space-y-4">
          {/* OVERDUE TASKS */}
          <Card className="border-slate-200 overflow-hidden shadow-sm">
            <AccordionItem value="overdue" className="border-b-0">
              <AccordionTrigger className="px-6 py-4 hover:bg-slate-50/50 hover:no-underline">
                <CardTitle className="flex items-center gap-3 text-rose-700 text-base font-bold">
                  <AlertCircle className="h-5 w-5 text-rose-600" />
                  <span>Overdue Tasks & Reminders (Action Required)</span>
                  <Badge variant="destructive" className="bg-rose-100 text-rose-800 border-rose-200 font-bold">
                    {overdue.length}
                  </Badge>
                </CardTitle>
              </AccordionTrigger>
              <AccordionContent className="p-0 border-t border-slate-100">
                <TaskTable tasksList={overdue} />
              </AccordionContent>
            </AccordionItem>
          </Card>

          {/* UPCOMING & TODAY TASKS */}
          <Card className="border-slate-200 overflow-hidden shadow-sm">
            <AccordionItem value="upcoming" className="border-b-0">
              <AccordionTrigger className="px-6 py-4 hover:bg-slate-50/50 hover:no-underline">
                <CardTitle className="flex items-center gap-3 text-slate-800 text-base font-bold">
                  <Clock className="h-5 w-5 text-[#095c7b]" />
                  <span>Today & Upcoming Tasks</span>
                  <Badge variant="secondary" className="bg-[#095c7b]/10 text-[#095c7b] border-none font-bold">
                    {upcoming.length}
                  </Badge>
                </CardTitle>
              </AccordionTrigger>
              <AccordionContent className="p-0 border-t border-slate-100">
                <TaskTable tasksList={upcoming} />
              </AccordionContent>
            </AccordionItem>
          </Card>

          {/* SNOOZED TASKS */}
          <Card className="border-slate-200 overflow-hidden shadow-sm">
            <AccordionItem value="snoozed" className="border-b-0">
              <AccordionTrigger className="px-6 py-4 hover:bg-slate-50/50 hover:no-underline">
                <CardTitle className="flex items-center gap-3 text-amber-800 text-base font-bold">
                  <BellOff className="h-5 w-5 text-amber-600" />
                  <span>Snoozed Tasks & Reminders</span>
                  <Badge variant="outline" className="bg-amber-50 text-amber-800 border-amber-300 font-bold">
                    {snoozed.length}
                  </Badge>
                </CardTitle>
              </AccordionTrigger>
              <AccordionContent className="p-0 border-t border-slate-100">
                <TaskTable tasksList={snoozed} />
              </AccordionContent>
            </AccordionItem>
          </Card>

          {/* COMPLETED TASKS */}
          <Card className="border-slate-200 overflow-hidden shadow-sm">
            <AccordionItem value="completed" className="border-b-0">
              <AccordionTrigger className="px-6 py-4 hover:bg-slate-50/50 hover:no-underline">
                <CardTitle className="flex items-center gap-3 text-slate-600 text-base font-bold">
                  <CheckCircle2 className="h-5 w-5 text-emerald-600" />
                  <span>Completed Tasks</span>
                  <Badge variant="outline" className="bg-emerald-50 text-emerald-800 border-emerald-300 font-bold">
                    {completed.length}
                  </Badge>
                </CardTitle>
              </AccordionTrigger>
              <AccordionContent className="p-0 border-t border-slate-100">
                <TaskTable tasksList={completed} />
              </AccordionContent>
            </AccordionItem>
          </Card>
        </Accordion>
      )}

      {/* EDIT TASK DIALOG */}
      <EditTaskDialog
        task={editingTask}
        open={isEditTaskOpen}
        onOpenChange={setIsEditTaskOpen}
        onTaskUpdated={handleTaskUpdatedInPage}
      />
      <ExportRequestDialog {...exportAccess.dialogProps} />
    </div>
  );
}
