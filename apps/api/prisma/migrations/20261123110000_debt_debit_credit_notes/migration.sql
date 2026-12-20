-- Mistake corrections: debit note (increase) / credit note (decrease)
ALTER TABLE `DebtLedgerEntry` MODIFY COLUMN `kind` ENUM('charge', 'payment', 'adjustment', 'debit_note', 'credit_note') NOT NULL;
