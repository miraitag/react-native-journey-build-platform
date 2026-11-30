import { useState } from 'react';
import { Button, Dialog, DialogContent } from '@rnjb/ui';
import { useT } from '../app/preferences.ts';
import { CommitInput } from './CommitInput.tsx';
import { useComponentDialog, type ComponentRequest } from './component-dialog.ts';
import { confirmCreateComponent, confirmExposeProp } from './node-actions.ts';

/** Asks for the name of a new component or of a prop to expose. */
export function ComponentDialog() {
  const request = useComponentDialog((state) => state.request);
  const close = useComponentDialog((state) => state.close);
  const i18n = useT();
  const create = request?.kind === 'create';
  return (
    <Dialog open={request !== undefined} onOpenChange={(next) => !next && close()}>
      {request && (
        <DialogContent
          title={i18n.t(create ? 'editor.components.create' : 'editor.components.makeProp')}
          description={i18n.t(
            create
              ? 'editor.components.createDescription'
              : 'editor.components.makePropDescription',
          )}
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
    request.kind === 'create' ? 'editor.components.name' : 'editor.components.propName',
  );
  const confirm = () => {
    const done =
      request.kind === 'create'
        ? confirmCreateComponent(request.tabId, request.screenId, request.ids, name.trim())
        : confirmExposeProp(
            request.tabId,
            request.componentId,
            request.nodeId,
            request.propName,
            name.trim(),
          );
    if (done) onDone();
  };
  return (
    <div className="flex flex-col gap-4 px-5 pb-5">
      <CommitInput mono label={label} value={name} onCommit={setName} />
      <div className="flex justify-end gap-2">
        <Button variant="ghost" onClick={onDone}>
          {i18n.t('common.cancel')}
        </Button>
        <Button variant="primary" onClick={confirm}>
          {i18n.t('editor.components.confirm')}
        </Button>
      </div>
    </div>
  );
}
