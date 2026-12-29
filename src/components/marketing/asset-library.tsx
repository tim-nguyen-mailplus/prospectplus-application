'use client';

import { useState, useEffect, useRef } from 'react';
import { Card, CardHeader, CardTitle, CardDescription, CardContent } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { useToast } from '@/hooks/use-toast';
import { firestore, storage } from '@/lib/firebase';
import { collection, getDocs, addDoc, deleteDoc, doc, query, orderBy } from 'firebase/firestore';
import { ref, uploadBytesResumable, getDownloadURL, deleteObject } from 'firebase/storage';
import { Loader2, UploadCloud, Copy, Trash2, Image as ImageIcon, Link2 } from 'lucide-react';
import { FullScreenLoader } from '@/components/ui/loader';

interface Asset {
  id: string;
  name: string;
  url: string;
  path: string;
  size: number;
  type: string;
  createdAt: string;
}

export function AssetLibrary() {
  const [assets, setAssets] = useState<Asset[]>([]);
  const [loading, setLoading] = useState(true);
  const [uploading, setUploading] = useState(false);
  const [uploadProgress, setUploadProgress] = useState(0);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const { toast } = useToast();

  useEffect(() => {
    fetchAssets();
  }, []);

  const fetchAssets = async () => {
    setLoading(true);
    try {
      const q = query(collection(firestore, 'marketing_assets'), orderBy('createdAt', 'desc'));
      const snap = await getDocs(q);
      const list = snap.docs.map(doc => ({
        id: doc.id,
        ...doc.data()
      })) as Asset[];
      setAssets(list);
    } catch (error) {
      console.error('Error fetching assets:', error);
      toast({
        variant: 'destructive',
        title: 'Error',
        description: 'Failed to load assets.'
      });
    } finally {
      setLoading(false);
    }
  };

  const handleFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;

    if (!file.type.startsWith('image/')) {
      toast({
        variant: 'destructive',
        title: 'Invalid File',
        description: 'Only image files are supported.'
      });
      return;
    }

    if (file.size > 5 * 1024 * 1024) {
      toast({
        variant: 'destructive',
        title: 'File too large',
        description: 'Image must be less than 5MB.'
      });
      return;
    }

    uploadAsset(file);
    if (fileInputRef.current) {
      fileInputRef.current.value = '';
    }
  };

  const uploadAsset = (file: File) => {
    setUploading(true);
    setUploadProgress(0);

    const safeName = file.name.replace(/[^a-zA-Z0-9.\-_]/g, '_');
    const storagePath = `marketing_assets/${Date.now()}_${safeName}`;
    const storageRef = ref(storage, storagePath);

    const uploadTask = uploadBytesResumable(storageRef, file);

    uploadTask.on(
      'state_changed',
      (snapshot) => {
        const progress = (snapshot.bytesTransferred / snapshot.totalBytes) * 100;
        setUploadProgress(progress);
      },
      (error) => {
        console.error('Upload error:', error);
        toast({
          variant: 'destructive',
          title: 'Upload Failed',
          description: error.message
        });
        setUploading(false);
      },
      async () => {
        try {
          const downloadURL = await getDownloadURL(uploadTask.snapshot.ref);
          
          const assetData = {
            name: file.name,
            url: downloadURL,
            path: storagePath,
            size: file.size,
            type: file.type,
            createdAt: new Date().toISOString()
          };

          const docRef = await addDoc(collection(firestore, 'marketing_assets'), assetData);
          
          setAssets([{ id: docRef.id, ...assetData }, ...assets]);
          
          toast({
            title: 'Upload Successful',
            description: 'Image has been added to the library.'
          });
        } catch (error: any) {
          console.error('Error saving asset metadata:', error);
          toast({
            variant: 'destructive',
            title: 'Error',
            description: 'Image uploaded but failed to save to database.'
          });
        } finally {
          setUploading(false);
        }
      }
    );
  };

  const copyToClipboard = (text: string) => {
    navigator.clipboard.writeText(text);
    toast({
      title: 'Link Copied',
      description: 'Image URL copied to clipboard.'
    });
  };

  const handleDelete = async (asset: Asset) => {
    if (!confirm('Are you sure you want to delete this asset? It will break any emails currently using it.')) {
      return;
    }

    try {
      // 1. Delete from Storage
      const storageRef = ref(storage, asset.path);
      await deleteObject(storageRef).catch((e) => {
        console.warn('Storage object might already be deleted:', e);
      });

      // 2. Delete from Firestore
      await deleteDoc(doc(firestore, 'marketing_assets', asset.id));

      setAssets(assets.filter(a => a.id !== asset.id));
      
      toast({
        title: 'Asset Deleted'
      });
    } catch (error: any) {
      console.error('Delete failed:', error);
      toast({
        variant: 'destructive',
        title: 'Delete Failed',
        description: error.message
      });
    }
  };

  const formatBytes = (bytes: number) => {
    if (bytes === 0) return '0 B';
    const k = 1024;
    const sizes = ['B', 'KB', 'MB', 'GB'];
    const i = Math.floor(Math.log(bytes) / Math.log(k));
    return parseFloat((bytes / Math.pow(k, i)).toFixed(1)) + ' ' + sizes[i];
  };

  if (loading) {
    return <FullScreenLoader mode="fullscreen" message="Loading image asset library..." />;
  }

  return (
    <Card className="bg-white rounded-xl border border-slate-200/80 shadow-sm min-h-[600px] flex flex-col overflow-hidden">
      <CardHeader className="border-b border-slate-100 px-6 py-4 flex flex-col md:flex-row items-start md:items-center justify-between gap-4 bg-white">
        <div className="flex items-center gap-3">
          <div className="h-9 w-9 rounded-lg bg-[#095c7b]/10 text-[#095c7b] flex items-center justify-center shrink-0">
            <ImageIcon className="h-4.5 w-4.5" aria-hidden="true" />
          </div>
          <div>
            <div className="flex items-center gap-2">
              <CardTitle className="text-base font-semibold text-slate-900">
                Image Asset Library
              </CardTitle>
              <span className="text-[10px] font-bold bg-slate-100 text-slate-600 px-2 py-0.5 rounded-full">
                {assets.length} file{assets.length === 1 ? '' : 's'}
              </span>
            </div>
            <CardDescription className="text-xs text-slate-500 mt-0.5">
              Upload logos, banners, and graphics to use across your email templates and settings.
            </CardDescription>
          </div>
        </div>
        
        <div className="flex items-center gap-3">
          <Input 
            type="file" 
            accept="image/*" 
            className="hidden" 
            ref={fileInputRef}
            onChange={handleFileChange}
          />
          <Button 
            onClick={() => fileInputRef.current?.click()} 
            disabled={uploading}
            className="bg-[#095c7b] hover:bg-[#074b64] text-white h-9 text-xs font-semibold gap-2 shadow-xs cursor-pointer"
          >
            {uploading ? (
              <><Loader2 className="h-3.5 w-3.5 animate-spin" /> Uploading {Math.round(uploadProgress)}%</>
            ) : (
              <><UploadCloud className="h-4 w-4" aria-hidden="true" /> Upload Image</>
            )}
          </Button>
        </div>
      </CardHeader>
      
      <CardContent className="p-6 flex-1 bg-slate-50/50">
        {loading ? (
          <div className="flex h-64 items-center justify-center">
            <Loader2 className="h-8 w-8 animate-spin text-muted-foreground" />
          </div>
        ) : assets.length === 0 ? (
          <div className="flex flex-col items-center justify-center h-64 text-center border-2 border-dashed border-slate-200 rounded-xl bg-white p-6">
            <div className="h-12 w-12 rounded-full bg-slate-100 flex items-center justify-center mb-3">
              <UploadCloud className="h-6 w-6 text-slate-400" aria-hidden="true" />
            </div>
            <h3 className="text-sm font-semibold text-slate-800">No assets uploaded yet</h3>
            <p className="text-xs text-slate-500 mt-1 max-w-sm">
              Click the Upload Image button above to add PNG, JPG, or SVG graphics (up to 5MB) to your cloud library.
            </p>
          </div>
        ) : (
          <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 lg:grid-cols-4 gap-5">
            {assets.map((asset) => (
              <div key={asset.id} className="group relative bg-white border border-slate-200/80 rounded-xl overflow-hidden shadow-2xs hover:shadow-md hover:border-slate-300 transition-all">
                <div className="aspect-video bg-slate-100/80 flex items-center justify-center p-3 relative overflow-hidden">
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img 
                    src={asset.url} 
                    alt={asset.name} 
                    className="max-w-full max-h-full object-contain transition-transform duration-200 group-hover:scale-105"
                  />
                  
                  {/* Hover & Keyboard Focus Overlay */}
                  <div className="absolute inset-0 bg-slate-900/60 opacity-0 group-hover:opacity-100 group-focus-within:opacity-100 transition-opacity flex items-center justify-center gap-2">
                    <Button 
                      size="sm" 
                      variant="secondary" 
                      className="h-8 px-2.5 text-xs gap-1.5 font-medium cursor-pointer"
                      onClick={() => copyToClipboard(asset.url)}
                      title="Copy URL"
                    >
                      <Link2 className="h-3.5 w-3.5" aria-hidden="true" /> Copy URL
                    </Button>
                    <Button 
                      size="sm" 
                      variant="destructive" 
                      className="h-8 w-8 p-0 cursor-pointer"
                      onClick={() => handleDelete(asset)}
                      title="Delete Asset"
                      aria-label={`Delete ${asset.name}`}
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </Button>
                  </div>
                </div>
                <div className="p-3.5 border-t border-slate-100 bg-white">
                  <p className="text-xs font-semibold text-slate-800 truncate" title={asset.name}>
                    {asset.name}
                  </p>
                  <p className="text-[10px] text-slate-500 mt-1 flex justify-between font-medium">
                    <span>{new Date(asset.createdAt).toLocaleDateString()}</span>
                    <span className="font-mono">{formatBytes(asset.size)}</span>
                  </p>
                </div>
              </div>
            ))}
          </div>
        )}
      </CardContent>
    </Card>
  );
}
