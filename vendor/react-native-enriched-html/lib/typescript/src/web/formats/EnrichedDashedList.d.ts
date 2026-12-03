declare module '@tiptap/core' {
    interface Commands<ReturnType> {
        dashedList: {
            toggleDashedList: () => ReturnType;
        };
    }
}
export declare const EnrichedDashedList: import("@tiptap/core").Node<import("@tiptap/extension-list").BulletListOptions, any>;
