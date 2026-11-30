import { useState } from 'react';
import { Button, Dialog, DialogContent } from '@rnjb/ui';
import { useT } from '../app/preferences.ts';
import { CommitInput } from './CommitInput.tsx';
import { useComponentDialog, type ComponentRequest } from './component-dialog.ts';
import {
  confirmCreateComponent,
  confirmExposeProp,
  confirmRenameComponent,
} from './node-actions.ts';

/** Asks for the name of a new component or of a prop to expose. */
export function ComponentDialog() {
  const request = useComponentDialog((state) => state.request);
  const close = useComponentDialog((state) => state.close);
  const i18n = useT();
  const kind = request?.kind;
  const key = kind === 'create' ? 'create' : kind === 'rename' ? 'rename' : 'makeProp';
  return (
    <Dialog open={request !== undefined} onOpenChange={(next) => !next && close()}>
      {request && (
        <DialogContent
          title={i18n.t(`editor.components.${key}`)}
          description={i18n.t(`editor.components.${key}Description`)}
          closeLabel={i18n.t('common.close')}
          width={400}
        >
          <NameForm request={request} onDone={close} />
        </DialogContent>
      )}
    </Dialog>
  );
}

function NameForm({ request, onDone }: { request: ComponentRequest; onDone: () => void }) {
  const i18n = useT();
  const [name, setName] = useState(request.name);
  const label = i18n.t(
    request.kind === 'expose' ? 'editor.components.propName' : 'editor.components.name',
  );
  const confirm = (typed: string) => {
    const done =
      request.kind === 'create'
        ? confirmCreateComponent(request.tabId, request.screenId, request.ids, typed.trim())
        : request.kind === 'rename'
          ? confirmRenameComponent(request.tabId, request.componentId, typed.trim())
          : confirmExposeProp(
              request.tabId,
              request.componentId,
              request.nodeId,
              request.propName,
              typed.trim(),
            );
    if (done) onDone();
  };
  return (
    <form
      className="flex flex-col gap-4 px-5 pb-5"
      onSubmit={(event) => {
        event.preventDefault();
        // Enter commits the field in the same event, so read what is typed, not the state.
        confirm(event.currentTarget.querySelector('input')?.value ?? name);
      }}
    >
      <CommitInput mono label={label} value={name} onCommit={setName} />
      <div className="flex justify-end gap-2">
        <Button variant="ghost" type="button" onClick={onDone}>
          {i18n.t('common.cancel')}
        </Button>
        <Button variant="primary" type="submit">
          {i18n.t('editor.components.confirm')}
        </Button>
      </div>
    </form>
  );
}
