import { useTranslation } from 'react-i18next';
import { Alert, AlertDescription } from '@/components/ui/alert';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Checkbox } from '@/components/ui/checkbox';
import { Field, FieldContent, FieldDescription, FieldLabel } from '@/components/ui/field';
import { useProfile, useUpdateProfile } from '@/features/profile/queries';

/**
 * Notifications without the sums, for a lock screen someone else can read. Unlike the switches
 * above it, this one is the person's rather than the device's: it's kept on their profile, so a
 * phone and a laptop both follow it, including a device that has notifications off for now.
 */
export function PushAmountsCard() {
  const { t } = useTranslation();
  const profile = useProfile();
  const update = useUpdateProfile();
  // What was just asked for while it's on its way, so the box doesn't flick back meanwhile.
  const checked = (update.isPending ? update.variables.hidePushAmounts : profile.data?.hidePushAmounts) ?? false;

  return (
    <Card>
      <CardHeader>
        <CardTitle>{t('settings.notifications.everyDevice')}</CardTitle>
        <CardDescription>{t('settings.notifications.everyDeviceDescription')}</CardDescription>
      </CardHeader>
      <CardContent className="flex flex-col gap-3">
        <Field orientation="horizontal">
          <Checkbox
            id="push-hide-amounts"
            checked={checked}
            disabled={!profile.data || update.isPending}
            onCheckedChange={(next) => update.mutate({ hidePushAmounts: next === true })}
          />
          <FieldContent>
            <FieldLabel htmlFor="push-hide-amounts">{t('settings.notifications.hideAmounts.label')}</FieldLabel>
            <FieldDescription>{t('settings.notifications.hideAmounts.description')}</FieldDescription>
          </FieldContent>
        </Field>
        {update.isError && (
          <Alert variant="destructive">
            <AlertDescription>{t('errors.generic')}</AlertDescription>
          </Alert>
        )}
      </CardContent>
    </Card>
  );
}
