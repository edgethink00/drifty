"""Exercise the real X11 protocol on a disposable Xvfb display, not a user's desktop."""

import ctypes as c
import os
import sys
import unittest

from app.tracker.linux_workspace import build_snapshot, read_x11_window


@unittest.skipUnless(sys.platform == 'linux' and os.environ.get('DRIFTY_TEST_X11') == '1', 'isolated Xvfb required')
class LinuxX11Tests(unittest.TestCase):
    def test_reads_a_window_and_recovers_when_the_active_id_is_stale(self):
        xlib = c.CDLL('libX11.so.6')
        win, ptr = c.c_ulong, c.c_void_p

        def bind(name, result, *args):
            function = getattr(xlib, name)
            function.restype, function.argtypes = result, args
            return function

        connect = bind('XOpenDisplay', ptr, c.c_char_p)
        close = bind('XCloseDisplay', c.c_int, ptr)
        root_window = bind('XDefaultRootWindow', win, ptr)
        create = bind('XCreateSimpleWindow', win, ptr, win, c.c_int, c.c_int,
                      c.c_uint, c.c_uint, c.c_uint, win, win)
        atom = bind('XInternAtom', win, ptr, c.c_char_p, c.c_int)
        change = bind('XChangeProperty', c.c_int, ptr, win, win, win, c.c_int, c.c_int, ptr, c.c_int)
        delete = bind('XDeleteProperty', c.c_int, ptr, win, win)
        destroy = bind('XDestroyWindow', c.c_int, ptr, win)
        sync = bind('XSync', c.c_int, ptr, c.c_int)

        display = connect(None)
        self.assertTrue(display, 'Xvfb must be running')
        self.addCleanup(close, display)
        root = root_window(display)
        active = atom(display, b'_NET_ACTIVE_WINDOW', 0)
        self.addCleanup(delete, display, root, active)
        window = create(display, root, 0, 0, 200, 100, 0, 0, 0)
        title = 'Example — Mozilla Firefox Private Browsing'

        def text(name, kind, data):
            change(display, window, atom(display, name, 0), atom(display, kind, 0),
                   8, 0, c.cast(c.c_char_p(data), ptr), len(data))
        text(b'WM_CLASS', b'STRING', b'Navigator\0firefox\0')
        text(b'_NET_WM_NAME', b'UTF8_STRING', title.encode())
        change(display, root, active, atom(display, b'WINDOW', 0), 32, 0, c.byref(win(window)), 1)
        sync(display, 0)

        observed, error = read_x11_window()
        self.assertIsNone(error)
        self.assertEqual(observed.app_name, 'firefox')
        self.assertEqual(observed.window_title, title)
        self.assertTrue(build_snapshot(observed).private_window)

        # Many window managers briefly leave the old ID while a window closes.
        destroy(display, window)
        sync(display, 0)
        observed, error = read_x11_window()
        self.assertIsNone(observed)
        self.assertIn('no readable app identity', error)
