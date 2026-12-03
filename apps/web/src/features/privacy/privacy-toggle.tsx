import { EyeIcon, EyeOffIcon } from 'lucide-react';
import { observer } from 'mobx-react-lite';
import { useTranslation } from 'react-i18next';
import { Button } from '@/components/ui/button';
import { cn } from '@/lib/utils';
import { useStores } from '@/stores/stores-context';

/**
 * Hides every amount on this device, or shows them again: for checking the app where someone
 * might be looking over a shoulder. A pressed toggle with one name, so a screen reader says
 * whether amounts are hidden rather than what pressing would do.
 */
export const PrivacyToggle = observer(function PrivacyToggle({ className }: { className?: string }) {
  const { t } = useTranslation();
  const { privacy } = useStores();
  const hidden = privacy.amountsHidden;

  return (
    <Button
      variant="ghost"
      size="icon"
      className={cn('text-muted-foreground', className)}
      aria-pressed={hidden}
      aria-label={t('privacy.hideAmounts')}
      title={t('privacy.hideAmounts')}
      onClick={privacy.toggle}
    >
      {hidden ? <EyeOffIcon /> : <EyeIcon />}
    </Button>
  );
});
