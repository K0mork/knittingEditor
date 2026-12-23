import type { ReactElement, ReactNode } from 'react';
import type { ChartDocument } from '../storage/database';
import { DocumentList } from './DocumentList';

export interface DocumentsPanelProps {
  documents: ChartDocument[];
  activeDocumentId: string;
  documentsNote?: ReactNode;
  onCreateNewDocument: () => void;
  onOpenDocument: (document: ChartDocument) => void;
  onRenameDocument: (document: ChartDocument) => void;
  onDuplicateDocument: (document: ChartDocument) => void;
  onDeleteDocument: (document: ChartDocument) => void;
  onDeleteDocuments: (documents: ChartDocument[]) => void;
}

/** 編み図の新規作成と、保存済みの編み図の一覧を表示する。 */
export function DocumentsPanel({
  documents, activeDocumentId, documentsNote, onCreateNewDocument, onOpenDocument, onRenameDocument,
  onDuplicateDocument, onDeleteDocument, onDeleteDocuments,
}: DocumentsPanelProps): ReactElement {
  return <>
    <div className="panel-actions"><button className="primary" onClick={onCreateNewDocument}>新しい編み図</button></div>
    <DocumentList documents={documents} activeId={activeDocumentId}
      onOpen={onOpenDocument} onRename={onRenameDocument}
      onDuplicate={onDuplicateDocument} onDelete={onDeleteDocument}
      onDeleteMany={onDeleteDocuments} />
    {documentsNote && <div className="documents-note">{documentsNote}</div>}
  </>;
}
