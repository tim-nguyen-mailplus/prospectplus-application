
'use client'

import { Bell, ListTodo } from 'lucide-react'
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from '@/components/ui/popover'
import { Button } from './ui/button'
import { useEffect, useState } from 'react'
import type { Task } from '@/lib/types'
import { useAuth } from '@/hooks/use-auth'
import { clearTaskSnoozeInLead, getAllUserTasks, snoozeTaskInLead } from '@/services/firebase'
import { Badge } from './ui/badge'
import { Loader } from './ui/loader'
import { format, isPast, isToday } from 'date-fns'
import Link from 'next/link'
import { cn } from '@/lib/utils'
import { TaskSnoozePopover, isTaskSnoozed } from './task-snooze-popover'
import { useToast } from '@/hooks/use-toast'

export function TaskReminderBell() {
  const [tasks, setTasks] = useState<Array<Task & { leadId: string; leadName: string }>>([])
  const [loading, setLoading] = useState(true)
  const { user } = useAuth()
  const { toast } = useToast()

  useEffect(() => {
    const fetchTasks = async () => {
      if (!user?.displayName) return
      setLoading(true)
      try {
        const userTasks = await getAllUserTasks(user.displayName)
        setTasks(userTasks)
      } catch (error) {
        console.error('Failed to fetch tasks:', error)
      } finally {
        setLoading(false)
      }
    }

    fetchTasks()

    // Optionally, refresh tasks periodically
    const interval = setInterval(fetchTasks, 5 * 60 * 1000) // every 5 minutes
    return () => clearInterval(interval)
  }, [user])

  const dueTasks = tasks.filter(
    (task) =>
      !task.isCompleted &&
      !isTaskSnoozed(task) &&
      (isPast(new Date(task.dueDate)) || isToday(new Date(task.dueDate)))
  )

  const handleSnooze = async (task: Task & { leadId: string; leadName: string }, snoozedUntil: string) => {
    try {
      const meta = await snoozeTaskInLead(task.leadId, task.id, snoozedUntil, user?.displayName || undefined)
      setTasks((prev) => prev.map((t) => (t.id === task.id ? { ...t, ...meta } : t)))
      toast({
        title: 'Reminder Snoozed',
        description: `Snoozed until ${format(new Date(snoozedUntil), 'PP p')}.`,
      })
    } catch (error) {
      console.error('Failed to snooze task:', error)
      toast({ variant: 'destructive', title: 'Error', description: 'Failed to snooze reminder.' })
    }
  }

  const handleClearSnooze = async (task: Task & { leadId: string; leadName: string }) => {
    try {
      await clearTaskSnoozeInLead(task.leadId, task.id)
      setTasks((prev) =>
        prev.map((t) => (t.id === task.id ? { ...t, snoozedUntil: undefined, snoozedAt: undefined, snoozedBy: undefined } : t))
      )
    } catch (error) {
      console.error('Failed to clear snooze:', error)
    }
  }

  return (
    <Popover>
      <PopoverTrigger asChild>
        <Button variant="ghost" size="icon" className="relative">
          <Bell className="h-5 w-5" />
          {dueTasks.length > 0 && (
            <Badge
              variant="destructive"
              className="absolute -top-1 -right-1 h-5 w-5 justify-center rounded-full p-0"
            >
              {dueTasks.length}
            </Badge>
          )}
          <span className="sr-only">Task Reminders</span>
        </Button>
      </PopoverTrigger>
      <PopoverContent className="w-80">
        <div className="grid gap-4">
          <div className="space-y-2">
            <h4 className="font-medium leading-none flex items-center gap-2">
                <ListTodo className="h-5 w-5" />
                Task Reminders
            </h4>
            <p className="text-sm text-muted-foreground">
              You have {dueTasks.length} task(s) due.
            </p>
          </div>
          <div className="grid gap-2">
            {loading ? (
              <div className="flex justify-center p-4">
                <Loader />
              </div>
            ) : dueTasks.length > 0 ? (
              dueTasks.map((task) => (
                <div key={task.id} className="grid grid-cols-[20px_1fr_auto] items-start gap-1 pb-3 border-b border-slate-100 last:border-b-0 last:pb-0">
                  <span className={cn(
                      "flex h-2 w-2 translate-y-1.5 rounded-full",
                      isPast(new Date(task.dueDate)) ? 'bg-red-500' : 'bg-yellow-500'
                  )} />
                  <div className="grid gap-1 min-w-0">
                    <p className="text-sm font-medium leading-none truncate">
                      <Link href={`/leads/${task.leadId}`} className="hover:underline">
                        {task.leadName}
                      </Link>
                    </p>
                    <p className="text-sm text-muted-foreground">{task.title}</p>
                    <p className="text-xs text-muted-foreground">Due: {format(new Date(task.dueDate), 'PP p')}</p>
                  </div>
                  <TaskSnoozePopover
                    task={task}
                    onSnooze={(until) => handleSnooze(task, until)}
                    onClearSnooze={() => handleClearSnooze(task)}
                  />
                </div>
              ))
            ) : (
              <p className="text-sm text-center text-muted-foreground p-4">
                No overdue or upcoming tasks.
              </p>
            )}
          </div>
        </div>
      </PopoverContent>
    </Popover>
  )
}
