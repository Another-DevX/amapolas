import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  AccountSummary,
  Charge,
  Contact,
  LedgerEvent,
  MockRampOrder,
  MockRampQuote,
  Pocket,
  TransferBuildResponse,
  TransferSubmitResponse,
} from '@/api/types';
import { useSession } from '@/auth/SessionContext';

export const QUERY_KEYS = {
  accountSummary: ['account', 'summary'] as const,
  charge: (id: string) => ['charge', id] as const,
  pockets: ['pockets'] as const,
  ledger: ['ledger'] as const,
  contacts: ['contacts'] as const,
};

export function useContacts() {
  const { apiClient, session } = useSession();
  return useQuery<Contact[]>({
    queryKey: [...QUERY_KEYS.contacts, session?.userId, session?.env],
    queryFn: () => {
      if (!apiClient) throw new Error('Sesión no iniciada');
      return apiClient.getContacts();
    },
    enabled: Boolean(apiClient && session),
    staleTime: 60_000,
  });
}

export function useAccountSummary() {
  const { apiClient, session } = useSession();
  return useQuery<AccountSummary>({
    queryKey: [...QUERY_KEYS.accountSummary, session?.userId, session?.env],
    queryFn: () => {
      if (!apiClient) throw new Error('Sesión no iniciada');
      return apiClient.getAccountSummary();
    },
    enabled: Boolean(apiClient && session),
    refetchInterval: 15_000,
  });
}

export function useCreateCharge() {
  const { apiClient } = useSession();
  return useMutation<Charge, Error, { amountCents: number; note?: string }>({
    mutationFn: (input) => {
      if (!apiClient) throw new Error('Sesión no iniciada');
      return apiClient.createCharge(input);
    },
  });
}

export function useChargeStatus(chargeId: string | null, shouldPoll: boolean) {
  const { apiClient } = useSession();
  return useQuery<Charge>({
    queryKey: QUERY_KEYS.charge(chargeId ?? ''),
    queryFn: () => {
      if (!apiClient || !chargeId) throw new Error('Cobro no disponible');
      return apiClient.getCharge(chargeId);
    },
    enabled: Boolean(apiClient && chargeId),
    refetchInterval: shouldPoll ? 2000 : false,
  });
}

export function useBuildTransfer() {
  const { apiClient } = useSession();
  return useMutation<
    TransferBuildResponse,
    Error,
    {
      idempotencyKey: string;
      destination: string;
      recipientName?: string;
      amountCents: number;
      memo?: string;
    }
  >({
    mutationFn: (input) => {
      if (!apiClient) throw new Error('Sesión no iniciada');
      return apiClient.buildTransfer(input);
    },
  });
}

export function useSubmitTransfer() {
  const { apiClient } = useSession();
  const queryClient = useQueryClient();
  return useMutation<
    TransferSubmitResponse,
    Error,
    { idempotencyKey: string; signedXdr: string; simulateTimeout?: boolean }
  >({
    mutationFn: (input) => {
      if (!apiClient) throw new Error('Sesión no iniciada');
      return apiClient.submitTransfer(input);
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: QUERY_KEYS.accountSummary });
      queryClient.invalidateQueries({ queryKey: QUERY_KEYS.ledger });
    },
  });
}

export function useReleaseTransfer() {
  const { apiClient } = useSession();
  const queryClient = useQueryClient();
  return useMutation<{ released: boolean }, Error, { idempotencyKey: string }>({
    mutationFn: ({ idempotencyKey }) => {
      if (!apiClient) throw new Error('Sesión no iniciada');
      return apiClient.releaseTransfer(idempotencyKey);
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: QUERY_KEYS.accountSummary });
    },
  });
}

export function useRecoverTransfer() {
  const { apiClient } = useSession();
  const queryClient = useQueryClient();
  return useMutation<TransferSubmitResponse, Error, { idempotencyKey: string }>({
    mutationFn: ({ idempotencyKey }) => {
      if (!apiClient) throw new Error('Sesión no iniciada');
      return apiClient.getTransfer(idempotencyKey);
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: QUERY_KEYS.accountSummary });
      queryClient.invalidateQueries({ queryKey: QUERY_KEYS.ledger });
    },
  });
}

export function usePockets() {
  const { apiClient, session } = useSession();
  return useQuery<Pocket[]>({
    queryKey: [...QUERY_KEYS.pockets, session?.userId, session?.env],
    queryFn: () => {
      if (!apiClient) throw new Error('Sesión no iniciada');
      return apiClient.getPockets();
    },
    enabled: Boolean(apiClient && session),
  });
}

export function useCreatePocket() {
  const { apiClient } = useSession();
  const queryClient = useQueryClient();
  return useMutation<Pocket, Error, { name: string; initialDepositCents: number }>({
    mutationFn: (input) => {
      if (!apiClient) throw new Error('Sesión no iniciada');
      return apiClient.createPocket(input);
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: QUERY_KEYS.pockets });
      queryClient.invalidateQueries({ queryKey: QUERY_KEYS.accountSummary });
      queryClient.invalidateQueries({ queryKey: QUERY_KEYS.ledger });
    },
  });
}

export function usePocketMove() {
  const { apiClient } = useSession();
  const queryClient = useQueryClient();
  return useMutation<
    Pocket,
    Error,
    { pocketId: string; direction: 'deposit' | 'withdraw'; amountCents: number }
  >({
    mutationFn: ({ pocketId, direction, amountCents }) => {
      if (!apiClient) throw new Error('Sesión no iniciada');
      return direction === 'deposit'
        ? apiClient.depositPocket(pocketId, amountCents)
        : apiClient.withdrawPocket(pocketId, amountCents);
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: QUERY_KEYS.pockets });
      queryClient.invalidateQueries({ queryKey: QUERY_KEYS.accountSummary });
      queryClient.invalidateQueries({ queryKey: QUERY_KEYS.ledger });
    },
  });
}

export function useLedger() {
  const { apiClient, session } = useSession();
  return useQuery<LedgerEvent[]>({
    queryKey: [...QUERY_KEYS.ledger, session?.userId, session?.env],
    queryFn: () => {
      if (!apiClient) throw new Error('Sesión no iniciada');
      return apiClient.getHistory();
    },
    enabled: Boolean(apiClient && session),
  });
}

export function useCreateMockRampQuote() {
  const { apiClient } = useSession();
  return useMutation<
    MockRampQuote,
    Error,
    { direction: 'CASH_IN' | 'CASH_OUT'; amountCents: number }
  >({
    mutationFn: (input) => {
      if (!apiClient) throw new Error('Sesión no iniciada');
      return apiClient.createMockRampQuote(input);
    },
  });
}

export function useCreateMockRampOrder() {
  const { apiClient } = useSession();
  const queryClient = useQueryClient();
  return useMutation<
    MockRampOrder,
    Error,
    { direction: 'CASH_IN' | 'CASH_OUT'; amountCents: number }
  >({
    mutationFn: (input) => {
      if (!apiClient) throw new Error('Sesión no iniciada');
      return apiClient.createMockRampOrder(input);
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: QUERY_KEYS.ledger });
    },
  });
}

export function useAdvanceMockRampOrder() {
  const { apiClient } = useSession();
  const queryClient = useQueryClient();
  return useMutation<MockRampOrder, Error, { order: MockRampOrder }>({
    mutationFn: ({ order }) => {
      if (!apiClient) throw new Error('Sesión no iniciada');
      return apiClient.advanceMockRampOrder(order.id);
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: QUERY_KEYS.accountSummary });
      queryClient.invalidateQueries({ queryKey: QUERY_KEYS.ledger });
    },
  });
}
