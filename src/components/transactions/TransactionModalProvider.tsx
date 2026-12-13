import React, { createContext, useCallback, useContext, useMemo, useState } from 'react';
import { notifyDataChanged } from '@/services/dataRefresh';
import { View } from 'react-native';
import { TransactionModal } from '@/components/transactions/TransactionModal';
import { useAuth } from '@/services/auth/AuthProvider';
import type {
  CreditCardTransaction,
  Transaction,
  TransactionType,
} from '@/types/database';

type NewTransactionType = TransactionType | 'card_expense';

interface TransactionModalRequest {
  type?: NewTransactionType;
  accountId?: string | null;
  cardId?: string | null;
  transaction?: Transaction | null;
  cardTransaction?: CreditCardTransaction | null;
  onSaved?: () => void;
}

interface TransactionModalContextValue {
  openTransactionModal: (request?: TransactionModalRequest) => void;
}

const TransactionModalContext = createContext<TransactionModalContextValue | null>(null);

export function useTransactionModal() {
  const context = useContext(TransactionModalContext);
  if (!context) {
    throw new Error('useTransactionModal deve ser usado dentro de TransactionModalProvider.');
  }
  return context;
}

export function TransactionModalProvider({ children }: React.PropsWithChildren) {
  const { user } = useAuth();
  const [visible, setVisible] = useState(false);
  const [request, setRequest] = useState<TransactionModalRequest>({});

  const openTransactionModal = useCallback((nextRequest: TransactionModalRequest = {}) => {
    setRequest(nextRequest);
    setVisible(true);
  }, []);

  const closeTransactionModal = useCallback(() => {
    setVisible(false);
    setRequest({});
  }, []);

  const handleSaved = useCallback(() => {
    if (request.onSaved) {
      request.onSaved();
    } else {
      // Abertura pelo botão "+" global: avisa as telas montadas para recarregarem.
      notifyDataChanged();
    }
    setVisible(false);
    setRequest({});
  }, [request]);

  const contextValue = useMemo(
    () => ({ openTransactionModal }),
    [openTransactionModal]
  );
  const initialType =
    request.transaction
      ? request.transaction.type
      : request.type ?? 'expense';

  return (
    <TransactionModalContext.Provider value={contextValue}>
      <View className="flex-1">
        {children}
        {user?.id ? (
          <TransactionModal
            visible={visible}
            userId={user.id}
            initialType={initialType}
            initialAccountId={request.accountId}
            initialCardId={request.cardId}
            transaction={request.transaction}
            cardTransaction={request.cardTransaction}
            onClose={closeTransactionModal}
            onSaved={handleSaved}
          />
        ) : null}
      </View>
    </TransactionModalContext.Provider>
  );
}
