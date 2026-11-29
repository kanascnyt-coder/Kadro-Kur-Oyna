import { useEffect, useRef, useState } from 'react';
import {
  collection,
  doc,
  getDoc,
  limit,
  onSnapshot,
  orderBy,
  query,
  where,
} from 'firebase/firestore';
import { AnaSayfaView } from '../AnaSayfaView';
import { AboutView } from './components/AboutView';
import { AdminView } from './components/AdminView';
import { AuthModal } from './components/AuthModal';
import { ChatView } from './components/ChatView';
import { ContactView } from './components/ContactView';
import { CreateRoomModal } from './components/CreateRoomModal';
import { DiscoverView } from './components/DiscoverView';
import { ErrorBoundary } from './components/ErrorBoundary';
import {
  HalisahaRandevuView,
  type FacilityItem,
  type RoomPrefillPayload,
} from '../HalisahaRandevuView';
import { Navbar } from './components/Navbar';
import { NotificationsModal } from './components/NotificationsModal';
import { PinModal } from './components/PinModal';
import { PitchBackdrop } from './components/PitchBackdrop';
import { RoomView } from './components/RoomView';
import { StudioView } from './components/StudioView';
import { TournamentsView } from './components/TournamentsView';
import { AuthProvider, useAuth } from './contexts/AuthContext';
import { ToastProvider, useToast } from './contexts/ToastContext';
import { db, handleFirestoreError, OperationType } from './firebase';
import type {
  AnnouncementData,
  AppView,
  ChatMessage,
  MatchHistoryItem,
  MatchRoom,
  NotificationItem,
  SponsorItem,
  Tournament,
} from './types';
import { extractRoomCode, getPinUnlockMap } from './utils/helpers';

function KadroKurShell() {
  const { user, authReady, isAdmin, logout } = useAuth();
  const { showToast } = useToast();

  const [currentView, setCurrentView] = useState<AppView>('welcome');
  const [activeRoomId, setActiveRoomId] = useState<string | null>(null);
  const [rooms, setRooms] = useState<MatchRoom[]>([]);
  const [tournaments, setTournaments] = useState<Tournament[]>([]);
  const [sponsors, setSponsors] = useState<SponsorItem[]>([]);
  const [facilities, setFacilities] = useState<FacilityItem[]>([]);
  const [matchHistory, setMatchHistory] = useState<MatchHistoryItem[]>([]);
  const [generalMessages, setGeneralMessages] = useState<ChatMessage[]>([]);
  const [notifications, setNotifications] = useState<NotificationItem[]>([]);
  const [announcement, setAnnouncement] = useState<AnnouncementData | null>(null);
  const [bookingPrefill, setBookingPrefill] = useState<RoomPrefillPayload | null>(null);

  const [authModalOpen, setAuthModalOpen] = useState(false);
  const [createRoomOpen, setCreateRoomOpen] = useState(false);
  const [notificationsOpen, setNotificationsOpen] = useState(false);
  const [pendingPinRoom, setPendingPinRoom] = useState<MatchRoom | null>(null);
  const [unreadChatCount, setUnreadChatCount] = useState(0);

  const initialChatLoaded = useRef(false);
  const currentViewRef = useRef<AppView>('welcome');
  currentViewRef.current = currentView;

  useEffect(() => {
    const unsubRooms = onSnapshot(
      query(collection(db, 'rooms'), limit(100)),
      (snap) => {
        setRooms(snap.docs.map((d) => ({ ...(d.data() as MatchRoom), id: d.id })));
      },
      (err) => {
        console.warn('rooms listener:', err);
        setRooms([]);
      }
    );

    const unsubTours = onSnapshot(
      query(collection(db, 'tournaments'), limit(100)),
      (snap) => {
        setTournaments(
          snap.docs.map((d) => ({
            id: d.id,
            ...(d.data() as Omit<Tournament, 'id'>),
          }))
        );
      },
      (err) => {
        console.warn('tournaments listener:', err);
        setTournaments([]);
      }
    );

    const unsubSponsors = onSnapshot(
      query(collection(db, 'sponsors'), limit(50)),
      (snap) => {
        setSponsors(
          snap.docs.map((d) => ({
            id: d.id,
            ...(d.data() as Omit<SponsorItem, 'id'>),
          }))
        );
      },
      (err) => {
        console.warn('sponsors listener:', err);
        setSponsors([]);
      }
    );

    const unsubFacilities = onSnapshot(
      query(collection(db, 'facilities'), limit(150)),
      (snap) => {
        setFacilities(
          snap.docs.map((d) => ({
            id: d.id,
            ...(d.data() as Omit<FacilityItem, 'id'>),
          }))
        );
      },
      (err) => {
        console.warn('facilities listener:', err);
        setFacilities([]);
      }
    );

    const unsubHistory = onSnapshot(
      query(collection(db, 'matchHistory'), orderBy('createdAt', 'desc'), limit(20)),
      (snap) => {
        setMatchHistory(
          snap.docs.map((d) => ({
            id: d.id,
            ...(d.data() as Omit<MatchHistoryItem, 'id'>),
          }))
        );
      },
      (err) => {
        console.warn('matchHistory listener:', err);
        setMatchHistory([]);
      }
    );

    const unsubAnnouncement = onSnapshot(
      doc(db, 'announcements', 'current'),
      (snap) => {
        setAnnouncement(snap.exists() ? (snap.data() as AnnouncementData) : null);
      },
      () => setAnnouncement(null)
    );

    return () => {
      unsubRooms();
      unsubTours();
      unsubSponsors();
      unsubFacilities();
      unsubHistory();
      unsubAnnouncement();
    };
  }, []);

  useEffect(() => {
    if (!authReady || !user) {
      setGeneralMessages([]);
      setNotifications([]);
      initialChatLoaded.current = false;
      return;
    }

    const chatQ = query(collection(db, 'generalChat'), orderBy('createdAt', 'asc'), limit(80));
    const unsubChat = onSnapshot(
      chatQ,
      (snap) => {
        const list = snap.docs.map((d) => ({
          id: d.id,
          ...(d.data() as Omit<ChatMessage, 'id'>),
        }));
        setGeneralMessages(list);
        if (!initialChatLoaded.current) {
          initialChatLoaded.current = true;
        } else if (currentViewRef.current !== 'chat') {
          setUnreadChatCount((c) => c + 1);
          showToast('Genel sohbette yeni mesaj var.', 'info');
        }
      },
      (err) => {
        console.warn('generalChat listener:', err);
      }
    );

    const notifQ = query(
      collection(db, 'notifications'),
      where('recipientUid', '==', user.uid),
      limit(25)
    );
    const unsubNotif = onSnapshot(
      notifQ,
      (snap) => {
        setNotifications(
          snap.docs.map((d) => ({
            id: d.id,
            ...(d.data() as Omit<NotificationItem, 'id'>),
          }))
        );
      },
      (err) => {
        console.warn('notifications listener:', err);
      }
    );

    return () => {
      unsubChat();
      unsubNotif();
    };
  }, [authReady, user, showToast]);

  const openRoom = async (rawId: string) => {
    const cleanId = extractRoomCode(rawId);
    if (!cleanId) {
      showToast('Geçerli bir oda kodu girin.', 'warn');
      return;
    }

    try {
      const snap = await getDoc(doc(db, 'rooms', cleanId));
      if (!snap.exists()) {
        showToast(`"${cleanId}" kodlu oda bulunamadı.`, 'error');
        return;
      }
      const room = { ...(snap.data() as MatchRoom), id: snap.id };
      const unlockedMap = getPinUnlockMap();
      const bypassPin =
        !room.hasPin ||
        isAdmin ||
        (user && room.ownerUid === user.uid) ||
        (room.roomPinHash && unlockedMap[cleanId] === room.roomPinHash);

      if (!bypassPin) {
        setPendingPinRoom(room);
        return;
      }

      setActiveRoomId(cleanId);
      setCurrentView('room');
      try {
        const u = new URL(window.location.href);
        u.searchParams.set('room', cleanId);
        window.history.replaceState({}, '', u.toString());
      } catch {
        // ignore URL errors
      }
      window.scrollTo({ top: 0, behavior: 'smooth' });
    } catch (err) {
      handleFirestoreError(err, OperationType.GET, `rooms/${cleanId}`);
    }
  };

  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const roomParam = params.get('room');
    if (roomParam) {
      openRoom(roomParam);
    }
  }, []);

  const navigate = (view: AppView) => {
    if (view === 'admin' && !isAdmin) {
      showToast('Yönetim paneli yalnızca yetkili yöneticilere açıktır.', 'error');
      return;
    }
    if (view === 'chat') {
      setUnreadChatCount(0);
    }
    setCurrentView(view);
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  const handleOpenCreateRoom = () => {
    if (!user) {
      showToast('Maç odası oluşturmak için önce giriş yapmalısınız.', 'warn');
      setAuthModalOpen(true);
      return;
    }
    setCreateRoomOpen(true);
  };

  const handleOpenCreateRoomWithBooking = (prefill: RoomPrefillPayload) => {
    if (!user) {
      showToast('Maç odası oluşturmak için önce giriş yapmalısınız.', 'warn');
      setAuthModalOpen(true);
      return;
    }
    setBookingPrefill(prefill);
    setCreateRoomOpen(true);
  };

  const handleAnaSayfaSection = (
    section:
      | 'home'
      | 'rooms'
      | 'booking'
      | 'tournaments'
      | 'cards'
      | 'chat'
      | 'owner_panel'
      | 'admin_panel'
      | 'profile'
  ) => {
    if (section === 'home') {
      navigate('welcome');
    } else if (section === 'rooms') {
      navigate('discover');
    } else if (section === 'cards') {
      navigate('studio');
    } else if (section === 'owner_panel') {
      navigate('booking');
    } else if (section === 'admin_panel') {
      navigate('admin');
    } else if (section === 'profile') {
      if (!user) setAuthModalOpen(true);
      else navigate('welcome');
    } else {
      navigate(section);
    }
  };

  const unreadNotificationsCount = notifications.filter((n) => !n.read).length;

  return (
    <div className="min-h-screen flex flex-col relative">
      <PitchBackdrop dimmed={currentView === 'room'} />

      <Navbar
        currentView={currentView}
        onNavigate={navigate}
        onOpenAuth={() => setAuthModalOpen(true)}
        unreadChatCount={unreadChatCount}
        unreadNotificationsCount={unreadNotificationsCount}
        onToggleNotifications={() => setNotificationsOpen(true)}
        announcement={announcement}
      />

      <main className="relative z-10 flex-1 w-full">
        {currentView === 'welcome' && (
          <AnaSayfaView
            currentUser={
              user
                ? {
                    uid: user.uid,
                    displayName: user.displayName,
                    email: user.email,
                    photoURL: user.photoURL,
                    isAdmin,
                  }
                : null
            }
            activeSection="home"
            onNavigateSection={handleAnaSayfaSection}
            onRequireAuth={() => setAuthModalOpen(true)}
            onLogout={async () => {
              if (logout) await logout();
            }}
            onJoinRoom={(roomId) => openRoom(roomId)}
            onRoomCreated={(roomId) => openRoom(roomId)}
            onSelectFacility={() => navigate('booking')}
            onJoinTournament={() => navigate('tournaments')}
            onOpenCardStudio={() => navigate('studio')}
          />
        )}

        {currentView === 'discover' && (
          <DiscoverView
            rooms={rooms}
            sponsors={sponsors}
            matchHistory={matchHistory}
            onOpenCreateRoom={handleOpenCreateRoom}
            onOpenRoom={openRoom}
          />
        )}

        {currentView === 'room' && activeRoomId && (
          <RoomView
            roomId={activeRoomId}
            onBack={() => navigate('discover')}
            onOpenAuth={() => setAuthModalOpen(true)}
          />
        )}

        {currentView === 'tournaments' && (
          <TournamentsView
            tournaments={tournaments}
            onOpenAuth={() => setAuthModalOpen(true)}
          />
        )}

        {currentView === 'studio' && (
          <StudioView onOpenAuth={() => setAuthModalOpen(true)} />
        )}

        {currentView === 'chat' && (
          <ChatView
            messages={generalMessages}
            onOpenAuth={() => setAuthModalOpen(true)}
          />
        )}

        {currentView === 'booking' && (
          <section className="mx-auto max-w-6xl px-4 py-6">
            <HalisahaRandevuView
              currentUser={
                user
                  ? {
                      uid: user.uid,
                      displayName: user.displayName,
                      email: user.email,
                      emailVerified: user.emailVerified,
                    }
                  : null
              }
              facilities={facilities}
              onOpenCreateRoomWithBooking={handleOpenCreateRoomWithBooking}
              onRequireAuth={() => setAuthModalOpen(true)}
            />
          </section>
        )}

        {currentView === 'about' && <AboutView />}

        {currentView === 'contact' && (
          <ContactView onOpenAuth={() => setAuthModalOpen(true)} />
        )}

        {currentView === 'admin' && (
          <AdminView
            rooms={rooms}
            tournaments={tournaments}
            sponsors={sponsors}
            generalMessages={generalMessages}
            announcement={announcement}
            onOpenRoom={openRoom}
          />
        )}
      </main>

      <footer className="relative z-10 border-t border-white/10 bg-[#090D16]/85 px-4 py-4 text-center text-xs text-slate-400">
        KadroKur · Halı Saha Organizasyon, 3D Taktik ve Turnuva Platformu
      </footer>

      <AuthModal
        isOpen={authModalOpen}
        onClose={() => setAuthModalOpen(false)}
        onSuccess={(accountType) => {
          if (accountType === 'facility_owner') {
            setCurrentView('booking');
            showToast(
              'İşletme hesabınız hazır; tesis ve abonelik ekranına yönlendirildiniz.',
              'success'
            );
          } else {
            showToast('Giriş başarılı.', 'success');
          }
        }}
      />

      <CreateRoomModal
        open={createRoomOpen}
        prefill={bookingPrefill}
        onClose={() => {
          setCreateRoomOpen(false);
          setBookingPrefill(null);
        }}
        onCreated={(roomId) => {
          setBookingPrefill(null);
          openRoom(roomId);
        }}
      />

      <PinModal
        room={pendingPinRoom}
        onClose={() => setPendingPinRoom(null)}
        onUnlocked={(roomId) => {
          setPendingPinRoom(null);
          setActiveRoomId(roomId);
          setCurrentView('room');
        }}
      />

      <NotificationsModal
        open={notificationsOpen}
        notifications={notifications}
        onClose={() => setNotificationsOpen(false)}
      />
    </div>
  );
}

export default function App() {
  return (
    <ErrorBoundary>
      <ToastProvider>
        <AuthProvider>
          <KadroKurShell />
        </AuthProvider>
      </ToastProvider>
    </ErrorBoundary>
  );
}
