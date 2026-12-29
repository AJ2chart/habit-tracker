import type { Panel } from '@/components/action-panel';
import { catchUpNote, type DayKey, type Slot } from '@/logic';

/** Lot 48d : une séance du même type vient d'être ratée ; la rattraper la déplace, au lieu d'en compter une de plus. */
export const catchUpPanel = (missed: Slot, today: DayKey, onYes: () => void, onNo: () => void): Panel => ({
  title: `Rattraper ${missed.title}\u00a0?`,
  note: catchUpNote(missed, today),
  actions: [
    { label: 'Oui, la rattraper', spoken: 'Oui, la rattraper', onPress: onYes },
    { label: 'Non, une de plus', spoken: 'Non, une de plus', onPress: onNo },
  ],
});
