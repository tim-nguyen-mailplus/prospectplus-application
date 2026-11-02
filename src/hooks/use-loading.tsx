'use client';

import { createContext, useState, useContext, ReactNode, useCallback } from 'react';
import { FullScreenLoader } from '@/components/ui/loader';

interface GlobalLoadingOptions {
  sublabel?: string;
  value?: number;
  steps?: string[];
  completedSteps?: number;
}

interface LoadingContextType {
  isLoading: boolean;
  loadingMessage: string;
  loadingOptions?: GlobalLoadingOptions;
  setGlobalLoading: (loading: boolean, message?: string, options?: GlobalLoadingOptions) => void;
}

const LoadingContext = createContext<LoadingContextType | undefined>(undefined);

export function LoadingProvider({ children }: { children: ReactNode }) {
  const [isLoading, setIsLoading] = useState(false);
  const [loadingMessage, setLoadingMessage] = useState('Loading...');
  const [loadingOptions, setLoadingOptions] = useState<GlobalLoadingOptions | undefined>(undefined);

  const setGlobalLoading = useCallback(
    (loading: boolean, message = 'Loading...', options?: GlobalLoadingOptions) => {
      setIsLoading(loading);
      setLoadingMessage(message);
      setLoadingOptions(options);
    },
    []
  );

  return (
    <LoadingContext.Provider value={{ isLoading, loadingMessage, loadingOptions, setGlobalLoading }}>
      {children}
    </LoadingContext.Provider>
  );
}

export function useLoading() {
  const context = useContext(LoadingContext);
  if (context === undefined) {
    throw new Error('useLoading must be used within a LoadingProvider');
  }
  return context;
}

export function GlobalLoader() {
  const { isLoading, loadingMessage, loadingOptions } = useLoading();

  if (!isLoading) {
    return null;
  }

  return (
    <FullScreenLoader
      message={loadingMessage}
      sublabel={loadingOptions?.sublabel}
      value={loadingOptions?.value}
      steps={loadingOptions?.steps}
      completedSteps={loadingOptions?.completedSteps}
    />
  );
}
