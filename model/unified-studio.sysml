package UnifiedStudio {
    doc /* Proposed suite model. AG0 will decide the implementation choices. */

    part def Workbench;
    part def NotepadWorkbench :> Workbench;
    part def MarkdownWorkbench :> Workbench;
    part def NotebookWorkbench :> Workbench;
    part def CsvWorkbench :> Workbench;
    part def StructuredWorkbench :> Workbench;

    part def StudioLauncher;
    part def WorkspaceService;
    part def TransferService;
    part def NotebookExecutionBoundary;

    part def StudioSuite {
        part launcher : StudioLauncher;
        part workspace : WorkspaceService;
        part transfers : TransferService;
        part notebookExecution : NotebookExecutionBoundary;
        part notepad : NotepadWorkbench;
        part markdown : MarkdownWorkbench;
        part notebook : NotebookWorkbench;
        part csv : CsvWorkbench;
        part structured : StructuredWorkbench;
    }

    requirement <'US-001'> localWorkspace {
        subject suite : StudioSuite;
        doc /* Default workspace operations shall stay local and within user-approved workspace scope. */
    }

    requirement <'US-002'> standaloneCompatibility {
        subject suite : StudioSuite;
        doc /* Migration shall preserve supported standalone launch and provide a reversible path for each legacy workbench. */
    }

    requirement <'US-003'> durableTransfer {
        subject suite : StudioSuite;
        doc /* Acknowledged transfers shall survive restart. Retry shall preserve the document without duplicate insertion. */
    }

    requirement <'US-004'> documentFidelity {
        subject suite : StudioSuite;
        doc /* File and transfer contracts shall preserve content and applicable format or language metadata. */
    }

    requirement <'US-005'> executionIsolation {
        subject suite : StudioSuite;
        doc /* Opening documents shall leave input inert. Notebook execution shall be explicit and isolated from workspace authority. */
    }

    requirement <'US-006'> delimitedAnalysis {
        subject suite : StudioSuite;
        doc /* CSV Studio shall support tabular inspection, filtering, sorting, calculations, charts, and explicit export scope. */
    }

    requirement <'US-007'> structuredInspection {
        subject suite : StudioSuite;
        doc /* Structured Studio shall link tree, source, and typed values while preserving access to the original text. */
    }

    requirement <'US-008'> platformVerification {
        subject suite : StudioSuite;
        doc /* Release claims shall identify pinned app revisions and cite verified platform behavior and documented limitations. */
    }
}
