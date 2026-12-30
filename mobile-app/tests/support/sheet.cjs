// A bottom sheet that closes at once: what is inside it, and that it says when it has gone.
module.exports = (page) => ({
  BottomSheet: function BottomSheet({ visible, onClose, onClosed, children }) {
    const was = page.react.useRef(visible);
    page.react.useEffect(() => { if (was.current && !visible) onClosed?.(); was.current = visible; }, [visible]);
    // The phone's own Back closes it, as in the app.
    return visible ? { type: 'Sheet', props: { onRequestClose: onClose, children } } : null;
  },
});
