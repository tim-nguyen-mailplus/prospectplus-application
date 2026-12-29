'use client';

import { useState, useEffect, useRef } from 'react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Card, CardHeader, CardTitle, CardDescription, CardContent } from '@/components/ui/card';
import { useToast } from '@/hooks/use-toast';
import { firestore } from '@/lib/firebase';
import { collection, getDocs, addDoc, doc, updateDoc, deleteDoc, getDoc } from 'firebase/firestore';
import { Loader2, Plus, Save, Trash2, Copy, Image as ImageIcon, AlignLeft } from 'lucide-react';
import { VisualIframeEditor } from '@/components/ui/visual-iframe-editor';
import { BrandProfile } from '@/lib/types';
import { Textarea } from '@/components/ui/textarea';
import { FullScreenLoader } from '@/components/ui/loader';

export interface Snippet {
  id?: string;
  name: string;
  type: 'banner' | 'footer';
  content: string;
  createdAt: string;
  updatedAt: string;
}

export function SnippetBuilder() {
  const [snippets, setSnippets] = useState<Snippet[]>([]);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [selectedSnippet, setSelectedSnippet] = useState<Snippet | null>(null);

  // Editor states
  const [name, setName] = useState('');
  const [type, setType] = useState<'banner' | 'footer'>('footer');
  const [content, setContent] = useState('');
  const [editorMode, setEditorMode] = useState<'visual' | 'code'>('visual');

  const { toast } = useToast();
  const [brandProfile, setBrandProfile] = useState<BrandProfile | null>(null);

  useEffect(() => {
    fetchSnippets();
    fetchBrandProfile();
  }, []);

  const fetchBrandProfile = async () => {
    try {
      const docRef = doc(firestore, 'brandProfiles', 'default_company');
      const docSnap = await getDoc(docRef);
      if (docSnap.exists()) {
        setBrandProfile(docSnap.data() as BrandProfile);
      }
    } catch (error) {
      console.error('Error fetching brand profile:', error);
    }
  };

  const fetchSnippets = async () => {
    setLoading(true);
    try {
      const snap = await getDocs(collection(firestore, 'marketing_snippets'));
      const list = snap.docs.map(doc => ({
        id: doc.id,
        ...doc.data()
      })) as Snippet[];
      setSnippets(list.sort((a, b) => new Date(b.updatedAt).getTime() - new Date(a.updatedAt).getTime()));
    } catch (error) {
      console.error('Error fetching snippets:', error);
      toast({
        variant: 'destructive',
        title: 'Error',
        description: 'Failed to fetch snippets.'
      });
    } finally {
      setLoading(false);
    }
  };

  const handleSelectSnippet = (snippet: Snippet) => {
    setSelectedSnippet(snippet);
    setName(snippet.name);
    setType(snippet.type);
    setContent(snippet.content);
  };

  const handleNewSnippet = () => {
    setSelectedSnippet(null);
    setName('');
    setType('footer');
    setContent('<p style="text-align: center; font-size: 12px; color: #888;">Your default footer content here.</p>');
  };

  const handleSave = async () => {
    if (!name || !content) {
      toast({
        variant: 'destructive',
        title: 'Validation Error',
        description: 'Name and content are required.'
      });
      return;
    }

    setSaving(true);
    const now = new Date().toISOString();
    try {
      const data = {
        name,
        type,
        content,
        updatedAt: now
      };

      if (selectedSnippet?.id) {
        // Update
        const ref = doc(firestore, 'marketing_snippets', selectedSnippet.id);
        await updateDoc(ref, data);
        toast({ title: 'Success', description: 'Snippet updated successfully.' });
      } else {
        // Create
        const docRef = await addDoc(collection(firestore, 'marketing_snippets'), {
          ...data,
          createdAt: now
        });
        setSelectedSnippet({ id: docRef.id, ...data, createdAt: now });
        toast({ title: 'Success', description: 'Snippet created successfully.' });
      }
      fetchSnippets();
    } catch (error) {
      console.error('Error saving snippet:', error);
      toast({
        variant: 'destructive',
        title: 'Save Failed',
        description: 'Could not save the snippet to database.'
      });
    } finally {
      setSaving(false);
    }
  };

  const handleDelete = async (id: string, e: React.MouseEvent) => {
    e.stopPropagation();
    if (!confirm('Are you sure you want to delete this snippet?')) return;

    try {
      await deleteDoc(doc(firestore, 'marketing_snippets', id));
      toast({ title: 'Snippet Deleted' });
      if (selectedSnippet?.id === id) {
        handleNewSnippet();
      }
      fetchSnippets();
    } catch (error) {
      console.error('Delete failed:', error);
      toast({
        variant: 'destructive',
        title: 'Delete Failed'
      });
    }
  };

  const handleDuplicate = async (snippet: Snippet, e: React.MouseEvent) => {
    e.stopPropagation();
    
    setSaving(true);
    const now = new Date().toISOString();
    try {
      const data = {
        name: `${snippet.name} (Copy)`,
        type: snippet.type,
        content: snippet.content,
        updatedAt: now
      };

      await addDoc(collection(firestore, 'marketing_snippets'), {
        ...data,
        createdAt: now
      });
      toast({ title: 'Success', description: 'Snippet duplicated successfully.' });
      fetchSnippets();
    } catch (error) {
      console.error('Error duplicating snippet:', error);
      toast({
        variant: 'destructive',
        title: 'Duplicate Failed',
        description: 'Could not duplicate.'
      });
    } finally {
      setSaving(false);
    }
  };

  if (loading) {
    return <FullScreenLoader mode="fullscreen" message="Loading banners & footers..." />;
  }

  return (
    <div className="grid grid-cols-1 lg:grid-cols-[330px_minmax(0,1fr)] xl:grid-cols-[360px_minmax(0,1fr)] gap-5 lg:h-[calc(100vh-210px)] min-h-[680px]">
      {/* Sidebar */}
      <Card className="flex flex-col h-full bg-white rounded-xl border border-slate-200/80 shadow-sm overflow-hidden">
        <CardHeader className="border-b border-slate-100 px-4 py-3.5 flex flex-row items-center justify-between bg-white shrink-0">
          <div className="flex items-center gap-2.5">
            <div className="h-8 w-8 rounded-lg bg-[#095c7b]/10 text-[#095c7b] flex items-center justify-center shrink-0">
              <AlignLeft className="h-4 w-4" aria-hidden="true" />
            </div>
            <div>
              <div className="flex items-center gap-1.5">
                <CardTitle className="text-sm font-semibold text-slate-900">Banners &amp; Footers</CardTitle>
                <span className="text-[10px] font-bold bg-slate-100 text-slate-600 px-1.5 py-0.5 rounded-full">
                  {snippets.length}
                </span>
              </div>
              <CardDescription className="text-[11px] text-slate-500">Manage reusable blocks</CardDescription>
            </div>
          </div>
          <Button size="sm" onClick={handleNewSnippet} className="h-8 bg-[#095c7b] hover:bg-[#074b64] text-white gap-1 text-xs font-semibold cursor-pointer shadow-xs">
            <Plus className="h-3.5 w-3.5" aria-hidden="true" /> New
          </Button>
        </CardHeader>
        <CardContent className="flex-1 p-0 overflow-y-auto">
          {loading ? (
            <div className="flex h-40 items-center justify-center">
              <Loader2 className="h-6 w-6 animate-spin text-muted-foreground" />
            </div>
          ) : snippets.length === 0 ? (
            <div className="flex flex-col h-60 items-center justify-center p-6 text-center text-muted-foreground gap-2">
              <div className="h-10 w-10 rounded-full bg-slate-100 flex items-center justify-center">
                <AlignLeft className="h-5 w-5 text-slate-400" aria-hidden="true" />
              </div>
              <span className="text-xs font-semibold text-slate-700">No snippets built yet</span>
              <span className="text-[11px] text-slate-500">Click &quot;New&quot; to create a reusable banner or footer.</span>
            </div>
          ) : (
            <div className="divide-y divide-slate-100">
              {snippets.map(s => {
                const isSelected = selectedSnippet?.id === s.id;
                return (
                  <div
                    key={s.id}
                    onClick={() => handleSelectSnippet(s)}
                    className={`group p-3.5 cursor-pointer transition-all flex items-center justify-between gap-2 ${
                      isSelected
                        ? 'bg-[#095c7b]/[0.07] ring-1 ring-inset ring-[#095c7b]/20'
                        : 'hover:bg-slate-50/80'
                    }`}
                  >
                    <div className="flex flex-col gap-1 min-w-0 pr-2">
                      <span className={`text-xs truncate ${isSelected ? 'font-bold text-[#095c7b]' : 'font-semibold text-slate-800'}`}>{s.name}</span>
                      <span className="text-[10px] font-semibold uppercase tracking-wider text-slate-500 flex items-center gap-1">
                        {s.type === 'banner' ? <ImageIcon className="h-3 w-3 text-[#095c7b]" aria-hidden="true" /> : <AlignLeft className="h-3 w-3 text-teal-600" aria-hidden="true" />}
                        {s.type}
                      </span>
                      <span className="text-[10px] text-slate-400">
                        Updated {new Date(s.updatedAt).toLocaleDateString()}
                      </span>
                    </div>
                    <div className="flex items-center gap-0.5 shrink-0">
                      <Button
                        size="icon"
                        variant="ghost"
                        className="h-7 w-7 text-slate-400 hover:text-[#095c7b] hover:bg-[#095c7b]/10 cursor-pointer"
                        onClick={(e) => handleDuplicate(s, e)}
                        title="Duplicate Snippet"
                        aria-label={`Duplicate ${s.name}`}
                      >
                        <Copy className="h-3.5 w-3.5" />
                      </Button>
                      <Button
                        size="icon"
                        variant="ghost"
                        className="h-7 w-7 text-slate-400 hover:text-destructive hover:bg-destructive/10 cursor-pointer"
                        onClick={(e) => handleDelete(s.id!, e)}
                        title="Delete Snippet"
                        aria-label={`Delete ${s.name}`}
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </Button>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </CardContent>
      </Card>

      {/* Editor */}
      <Card className="flex flex-col h-full bg-white rounded-xl border border-slate-200/80 shadow-sm overflow-hidden min-w-0">
        <CardHeader className="border-b border-slate-100 px-5 py-3.5 flex flex-row items-center justify-between shrink-0 bg-white">
          <div className="flex items-center gap-2.5 flex-wrap min-w-0">
            <CardTitle className="text-base font-semibold text-slate-900 truncate">
              {selectedSnippet?.id ? `Edit ${type === 'banner' ? 'Banner' : 'Footer'}: ${name}` : 'New Reusable Snippet'}
            </CardTitle>
            <span className="inline-flex items-center px-2 py-0.5 rounded-full text-[10px] font-semibold bg-[#095c7b]/10 text-[#095c7b] shrink-0">
              {type === 'banner' ? 'Header Banner' : 'Brand Footer'}
            </span>
          </div>
          <div className="flex gap-2 items-center">
            <Button onClick={handleSave} disabled={saving} className="bg-[#095c7b] hover:bg-[#074b64] text-white gap-1.5 h-8 text-xs font-semibold shadow-xs cursor-pointer">
              {saving ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Save className="h-3.5 w-3.5" aria-hidden="true" />}
              Save Snippet
            </Button>
          </div>
        </CardHeader>

        <div className="flex-1 p-5 flex flex-col gap-5 overflow-y-auto bg-slate-50/50">
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4 bg-white p-4 rounded-xl border border-slate-200/80 shadow-2xs">
            <div className="space-y-1.5">
              <label className="text-[11px] font-semibold text-slate-600 uppercase tracking-wider">Snippet Name</label>
              <Input
                placeholder="e.g. EOFY Promo Banner"
                value={name}
                onChange={(e) => setName(e.target.value)}
                className="h-9 text-xs bg-slate-50/70 focus-visible:bg-white transition-colors"
              />
            </div>
            
            <div className="space-y-1.5">
              <label className="text-[11px] font-semibold text-slate-600 uppercase tracking-wider">Block Type</label>
              <div className="grid grid-cols-2 gap-1.5 bg-slate-100 p-1 rounded-lg border border-slate-200/80">
                <Button
                  type="button"
                  variant={type === 'banner' ? 'default' : 'ghost'}
                  className={`h-7 text-xs rounded-md cursor-pointer ${
                    type === 'banner' ? 'bg-[#095c7b] text-white hover:bg-[#074b64]' : 'text-slate-600 hover:text-slate-900'
                  }`}
                  onClick={() => setType('banner')}
                >
                  <ImageIcon className="h-3.5 w-3.5 mr-1.5" aria-hidden="true" /> Banner
                </Button>
                <Button
                  type="button"
                  variant={type === 'footer' ? 'default' : 'ghost'}
                  className={`h-7 text-xs rounded-md cursor-pointer ${
                    type === 'footer' ? 'bg-[#095c7b] text-white hover:bg-[#074b64]' : 'text-slate-600 hover:text-slate-900'
                  }`}
                  onClick={() => setType('footer')}
                >
                  <AlignLeft className="h-3.5 w-3.5 mr-1.5" aria-hidden="true" /> Footer
                </Button>
              </div>
            </div>
          </div>

          <div className="space-y-2.5 flex-1 flex flex-col min-h-[400px] bg-white p-4 rounded-xl border border-slate-200/80 shadow-2xs">
            <div className="flex justify-between items-center shrink-0 flex-wrap gap-2 pb-2 border-b border-slate-100">
              <label className="text-[11px] font-semibold text-slate-600 uppercase tracking-wider">Snippet Content</label>
              <div className="flex border border-slate-200/80 rounded-lg overflow-hidden bg-slate-100 p-0.5 gap-0.5">
                <Button
                  size="sm"
                  variant={editorMode === 'visual' ? 'default' : 'ghost'}
                  onClick={() => setEditorMode('visual')}
                  className={`h-7 text-xs px-3 rounded-md cursor-pointer ${
                    editorMode === 'visual' ? 'bg-[#095c7b] text-white hover:bg-[#074b64]' : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  Visual Preview
                </Button>
                <Button
                  size="sm"
                  variant={editorMode === 'code' ? 'default' : 'ghost'}
                  onClick={() => setEditorMode('code')}
                  className={`h-7 text-xs px-3 rounded-md cursor-pointer ${
                    editorMode === 'code' ? 'bg-[#095c7b] text-white hover:bg-[#074b64]' : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  HTML Source
                </Button>
              </div>
            </div>
            
            <div className="flex-1 flex flex-col relative bg-slate-50 rounded-lg overflow-hidden border border-slate-200/80">
               {editorMode === 'visual' ? (
                  <VisualIframeEditor 
                    body={content} 
                    setBody={setContent}
                    primaryColor={brandProfile?.designTokens?.primaryColor || '#095C7B'}
                    fontFamily={brandProfile?.designTokens?.fontFamily || '-apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif'}
                    logoUrl={brandProfile?.designTokens?.logoUrl}
                  />
                ) : (
                  <Textarea
                    placeholder="HTML content..."
                    value={content}
                    onChange={(e) => setContent(e.target.value)}
                    className="flex-1 font-mono text-xs bg-slate-950 text-slate-100 p-4 resize-none border-0 min-h-[400px]"
                  />
                )}
            </div>
          </div>
        </div>
      </Card>
    </div>
  );
}
