/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import { useState, useEffect, useMemo, useRef } from 'react';
import { 
  Users, 
  X, 
  RefreshCw, 
  Check, 
  Info, 
  HelpCircle, 
  Volume2, 
  VolumeX, 
  ArrowLeft, 
  RotateCcw,
  CheckCircle2,
  AlertTriangle,
  Sparkles,
  LayoutGrid
} from 'lucide-react';
import { motion, AnimatePresence } from 'motion/react';

// 좌석 타입 정의 (항상 4행 x 5열 = 총 20석)
interface Seat {
  id: number;   // 1 ~ 20번 자리번호
  row: number;  // 0 ~ 3행
  col: number;  // 0 ~ 4열
}

// 4x5 격자 좌석 배치 상수 생성 (1번부터 20번까지)
const SEATS_LAYOUT: Seat[] = Array.from({ length: 20 }, (_, i) => {
  const id = i + 1;
  const row = Math.floor(i / 5); // 행 (0 ~ 3)
  const col = i % 5;             // 열 (0 ~ 4)
  return { id, row, col };
});

export default function App() {
  // --- 상태 관리 (React States) ---
  
  // 학생 인원수 (초기값 null로 지정하여 시작 화면/선택 화면 표시)
  const [studentCount, setStudentCount] = useState<number | null>(null);
  
  // 지정된 빈자리(X)의 ID 목록
  const [blockedSeats, setBlockedSeats] = useState<number[]>([]);
  
  // 실제 배치 완료된 결과 데이터 (Key: 자리 ID, Value: 학생 이름)
  const [assignedSeats, setAssignedSeats] = useState<Record<number, string>>({});
  
  // 셔플 애니메이션 중 임시 화면용 배치 데이터 (셔플 중 무작위 학생 이름 플래시 효과용)
  const [tempAssignedSeats, setTempAssignedSeats] = useState<Record<number, string>>({});
  
  // 현재 셔플(자리 섞기) 진행 여부
  const [shuffling, setShuffling] = useState<boolean>(false);
  
  // 자리 배치가 이미 완료되었는지 여부
  const [isPlaced, setIsPlaced] = useState<boolean>(false);
  
  // 효과음 재생 활성화 여부 (기본 활성화)
  const [soundEnabled, setSoundEnabled] = useState<boolean>(true);
  
  // 사용 안내 모달/설명창 토글
  const [showGuide, setShowGuide] = useState<boolean>(false);

  // 셔플 애니메이션 타이머/인터벌 참조 객체 (언마운트 시 자동 해제용)
  const shuffleIntervalRef = useRef<NodeJS.Timeout | null>(null);

  // --- 오디오 효과음 함수 (Web Audio API 사용) ---
  const playSound = (type: 'tick' | 'success') => {
    if (!soundEnabled) return;
    try {
      const AudioContext = window.AudioContext || (window as any).webkitAudioContext;
      if (!AudioContext) return;
      const ctx = new AudioContext();
      
      if (type === 'tick') {
        // 자리가 섞일 때의 타닥거리는 짧은 소리
        const osc = ctx.createOscillator();
        const gain = ctx.createGain();
        osc.type = 'sine';
        osc.frequency.setValueAtTime(450 + Math.random() * 150, ctx.currentTime);
        gain.gain.setValueAtTime(0.04, ctx.currentTime);
        gain.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + 0.06);
        osc.connect(gain);
        gain.connect(ctx.destination);
        osc.start();
        osc.stop(ctx.currentTime + 0.06);
      } else if (type === 'success') {
        // 배치 완료 시 화음(차임) 사운드
        const now = ctx.currentTime;
        const playTone = (freq: number, delay: number, duration: number) => {
          const osc = ctx.createOscillator();
          const gain = ctx.createGain();
          osc.type = 'triangle';
          osc.frequency.setValueAtTime(freq, now + delay);
          gain.gain.setValueAtTime(0.06, now + delay);
          gain.gain.exponentialRampToValueAtTime(0.001, now + delay + duration);
          osc.connect(gain);
          gain.connect(ctx.destination);
          osc.start(now + delay);
          osc.stop(now + delay + duration);
        };
        // C5 -> E5 -> G5 -> C6 도미솔도 알페지오
        playTone(523.25, 0.0, 0.18); // 도 (C5)
        playTone(659.25, 0.08, 0.18); // 미 (E5)
        playTone(783.99, 0.16, 0.18); // 솔 (G5)
        playTone(1046.50, 0.24, 0.35); // 도 (C6)
      }
    } catch (e) {
      console.warn('Audio play blocked or unsupported by browser', e);
    }
  };

  // 컴포넌트 언마운트 시 인터벌 정리
  useEffect(() => {
    return () => {
      if (shuffleIntervalRef.current) {
        clearInterval(shuffleIntervalRef.current);
      }
    };
  }, []);

  // --- 계산된 속성들 (useMemo) ---
  
  // 현재 배치할 수 있는 남은 자리의 수 (총 20개 - 지정된 빈자리 수)
  const availableSeatsCount = useMemo(() => {
    return 20 - blockedSeats.length;
  }, [blockedSeats]);

  // 학생 수가 자리 수보다 많아서 배치가 아예 불가능한 상태인지 확인
  const isLayoutInvalid = useMemo(() => {
    if (studentCount === null) return false;
    return availableSeatsCount < studentCount;
  }, [availableSeatsCount, studentCount]);

  // --- 배열 섞기 유틸리티 (Fisher-Yates 알고리즘) ---
  const shuffleArray = <T,>(array: T[]): T[] => {
    const result = [...array];
    for (let i = result.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      [result[i], result[j]] = [result[j], result[i]];
    }
    return result;
  };

  // --- 핵심 기능 함수들 (Event Handlers) ---

  // 자리를 클릭했을 때 빈자리(X) 지정을 설정/해제하는 함수
  const handleSeatClick = (seatId: number) => {
    if (shuffling) return; // 섞는 중에는 빈자리 클릭 제한
    
    let newBlocked: number[];
    if (blockedSeats.includes(seatId)) {
      newBlocked = blockedSeats.filter(id => id !== seatId);
    } else {
      newBlocked = [...blockedSeats, seatId];
    }
    
    setBlockedSeats(newBlocked);
    
    // 배치판을 편집했으므로, 현재 배치 상태는 초기화하여 대기 모드로 돌아감
    setAssignedSeats({});
    setIsPlaced(false);
  };

  // 빈자리(X) 지정을 한 번에 모두 해제하는 초기화 함수
  const handleClearAllBlocked = () => {
    if (shuffling) return;
    setBlockedSeats([]);
    setAssignedSeats({});
    setIsPlaced(false);
  };

  // 셔플 애니메이션 시작 및 무작위 자리 배정 로직
  const handleAssignSeats = () => {
    if (studentCount === null || shuffling || isLayoutInvalid) return;

    // 1. 빈자리가 아닌(X 표시가 없는) 사용 가능한 좌석 ID 목록 추출
    const unblockedSeatIds = SEATS_LAYOUT
      .map(s => s.id)
      .filter(id => !blockedSeats.includes(id));

    setShuffling(true);
    setIsPlaced(false);

    let ticks = 0;
    const maxTicks = 12; // 셔플링 지속 주기 수 (12 * 80ms = 약 0.96초)

    // 이전에 돌고 있던 타이머가 있으면 안전하게 제거
    if (shuffleIntervalRef.current) {
      clearInterval(shuffleIntervalRef.current);
    }

    shuffleIntervalRef.current = setInterval(() => {
      ticks++;
      
      // 타닥 소리 재생
      playSound('tick');

      // 무작위로 학생 이름을 섞어서 실시간 시각 효과를 줌
      const tempMap: Record<number, string> = {};
      const randomShuffledIds = shuffleArray(unblockedSeatIds);
      
      for (let i = 0; i < studentCount; i++) {
        const seatId = randomShuffledIds[i];
        // 셔플 중에는 무작위 번호의 학생 명칭을 노출해 재미를 더함
        const randomStudentNum = Math.floor(Math.random() * studentCount) + 1;
        tempMap[seatId] = `학생${randomStudentNum}`;
      }
      setTempAssignedSeats(tempMap);

      // 마지막 프레임에서 최종 배정 처리 및 마무리
      if (ticks >= maxTicks) {
        if (shuffleIntervalRef.current) {
          clearInterval(shuffleIntervalRef.current);
        }

        // 실제 최종 섞기 진행
        const finalMap: Record<number, string> = {};
        const finalShuffledIds = shuffleArray(unblockedSeatIds);
        
        // 1번 학생부터 N번 학생까지 섞인 자리에 차례대로 배정
        for (let i = 0; i < studentCount; i++) {
          const seatId = finalShuffledIds[i];
          finalMap[seatId] = `학생${i + 1}`;
        }

        setAssignedSeats(finalMap);
        setTempAssignedSeats({});
        setShuffling(false);
        setIsPlaced(true);
        
        // 최종 성공 차임벨 재생
        playSound('success');
      }
    }, 80);
  };

  // 배치된 상태를 초기화하여 배치 전 교실 상태로 돌리는 함수
  const handleResetPlacementOnly = () => {
    if (shuffling) return;
    setAssignedSeats({});
    setIsPlaced(false);
  };

  // 학생 인원수를 완전히 다시 설정하기 위한 전체 리셋 함수
  const handleResetAll = () => {
    if (shuffling) return;
    setStudentCount(null);
    setBlockedSeats([]);
    setAssignedSeats({});
    setIsPlaced(false);
  };

  return (
    <div className="min-h-screen flex flex-col bg-slate-50 text-slate-800 selection:bg-indigo-100 selection:text-indigo-900 transition-colors duration-300">
      
      {/* --- 최상단 내비게이션 및 헤더 --- */}
      <header className="sticky top-0 z-40 bg-white/95 backdrop-blur-md border-b border-slate-200/80 shadow-sm transition-all duration-300">
        <div className="max-w-7xl mx-auto px-4 py-4 flex flex-wrap gap-4 items-center justify-between">
          
          {/* 로고 및 제목 영역 */}
          <div className="flex items-center gap-3">
            {studentCount !== null && (
              <button 
                id="back_to_onboarding_btn"
                onClick={handleResetAll}
                className="group flex items-center justify-center p-2 rounded-xl border border-slate-200 bg-white hover:bg-slate-50 text-slate-600 hover:text-slate-900 shadow-sm transition-all active:scale-95"
                title="인원수 다시 선택하기"
              >
                <ArrowLeft className="w-5 h-5 transition-transform group-hover:-translate-x-0.5" />
              </button>
            )}
            <div>
              <h1 className="text-xl md:text-2xl font-bold font-display tracking-tight text-slate-900 flex items-center gap-2">
                <span className="p-1.5 bg-indigo-50 text-indigo-600 rounded-xl">🪑</span>
                <span>교실 자리 바꾸기 프로그램</span>
              </h1>
              <p className="text-xs text-slate-500 hidden sm:block mt-0.5 font-sans font-medium">
                초보자도 쉽고 간단하게 만드는 공정한 랜덤 자리 배치 시스템
              </p>
            </div>
          </div>

          {/* 우측 설정/유틸 버튼 영역 */}
          <div className="flex items-center gap-2">
            {/* 효과음 켜기/끄기 토글 버튼 */}
            <button
              id="toggle_sound_btn"
              onClick={() => setSoundEnabled(!soundEnabled)}
              className={`flex items-center gap-2 px-3.5 py-2 rounded-xl border text-sm font-semibold shadow-sm transition-all active:scale-95 ${
                soundEnabled 
                  ? 'bg-indigo-50 border-indigo-200/80 text-indigo-700 hover:bg-indigo-100' 
                  : 'bg-white border-slate-200 text-slate-500 hover:bg-slate-50'
              }`}
              title={soundEnabled ? '효과음 끄기' : '효과음 켜기'}
            >
              {soundEnabled ? <Volume2 className="w-4 h-4" /> : <VolumeX className="w-4 h-4" />}
              <span className="hidden xs:inline">{soundEnabled ? '효과음 켜짐' : '효과음 꺼짐'}</span>
            </button>

            {/* 사용법 도움말 버튼 */}
            <button
              id="toggle_guide_btn"
              onClick={() => setShowGuide(!showGuide)}
              className={`flex items-center gap-2 px-3.5 py-2 rounded-xl border text-sm font-semibold shadow-sm transition-all active:scale-95 ${
                showGuide 
                  ? 'bg-amber-50 border-amber-200/80 text-amber-700' 
                  : 'bg-white border-slate-200 text-slate-600 hover:bg-slate-50'
              }`}
            >
              <HelpCircle className="w-4 h-4 text-amber-500" />
              <span className="hidden xs:inline">사용 방법</span>
            </button>
          </div>
        </div>
      </header>

      {/* --- 메인 콘텐츠 공간 --- */}
      <main className="flex-1 max-w-7xl w-full mx-auto px-4 py-8 flex flex-col justify-center">
        
        {/* 사용 가이드 패널 (열린 상태일 때 표시) */}
        <AnimatePresence>
          {showGuide && (
            <motion.div
              id="guide_panel"
              initial={{ opacity: 0, y: -15 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: -15 }}
              transition={{ duration: 0.2 }}
              className="mb-6 p-5 bg-amber-50/80 border border-amber-200/60 rounded-2xl shadow-sm text-sm text-slate-700 relative overflow-hidden"
            >
              <button 
                id="close_guide_btn"
                onClick={() => setShowGuide(false)}
                className="absolute top-4 right-4 p-1 hover:bg-amber-100 rounded-lg text-amber-700 transition-colors"
              >
                <X className="w-4 h-4" />
              </button>
              <h3 className="font-bold font-display text-amber-800 text-base mb-3 flex items-center gap-2">
                <Info className="w-4 h-4 text-amber-600" />
                선생님을 위한 자리 바꾸기 프로그램 이용 안내
              </h3>
              <ul className="space-y-2 list-decimal list-inside text-slate-600 font-sans">
                <li>처음 실행 시, 먼저 학생의 전체 <strong className="text-indigo-700">인원수(1~20명)</strong>를 선택해 주세요.</li>
                <li>교실 배치도에서 아이들을 앉히고 싶지 않은 자리가 있다면, 자리를 클릭하여 <strong className="text-rose-600">X(빈자리)</strong> 표시를 해 주세요. (파손된 책상이나 남는 여분 자리 활용 가능)</li>
                <li><strong className="text-emerald-700">[자리 무작위 배정]</strong> 버튼을 누르면, X 자리를 제외한 남은 공간에 학생1, 학생2... 순서대로 골고루 섞여 배정됩니다.</li>
                <li>자리배치가 완료된 후에도 <strong className="text-indigo-700">[다시 자리 배정]</strong>을 누르면 언제든지 배치를 새롭게 섞을 수 있으며, X로 지정한 자리는 계속 안전하게 유지됩니다.</li>
              </ul>
            </motion.div>
          )}
        </AnimatePresence>

        <AnimatePresence mode="wait">
          {studentCount === null ? (
            
            // ==========================================
            // [ PHASE 1 : 초기 인원수 선택 온보딩 화면 ]
            // ==========================================
            <motion.div
              key="onboarding"
              initial={{ opacity: 0, scale: 0.98 }}
              animate={{ opacity: 1, scale: 1 }}
              exit={{ opacity: 0, scale: 0.98 }}
              transition={{ duration: 0.25, ease: "easeOut" }}
              className="max-w-md w-full mx-auto py-6"
            >
              <div className="bg-white border border-slate-200/80 shadow-xl rounded-3xl p-8 relative overflow-hidden">
                {/* 배경 포인트 데코레이션 */}
                <div className="absolute top-0 left-0 right-0 h-2 bg-gradient-to-r from-indigo-500 via-purple-500 to-pink-500" />
                
                <div className="text-center mb-8">
                  <div className="inline-flex items-center justify-center w-20 h-20 bg-indigo-50 rounded-2xl text-4xl mb-4 shadow-inner">
                    👨‍🏫
                  </div>
                  <h2 className="text-2xl font-bold font-display tracking-tight text-slate-900">
                    반갑습니다, 선생님!
                  </h2>
                  <p className="text-sm text-slate-500 mt-2 font-medium">
                    새 자리를 정하기 위해 아래에 학급의 총 인원수를 설정해 주세요.
                  </p>
                </div>

                <div className="space-y-6">
                  {/* 드롭다운 영역 */}
                  <div className="space-y-2">
                    <label htmlFor="student_select" className="block text-sm font-semibold text-slate-700">
                      학급 학생 인원수 선택 (1명 ~ 최대 20명)
                    </label>
                    <div className="relative">
                      <select
                        id="student_select"
                        className="w-full h-12 pl-4 pr-10 bg-slate-50 hover:bg-slate-100 border-2 border-slate-200 hover:border-indigo-300 rounded-xl font-semibold text-slate-800 font-display transition-all focus:outline-none focus:border-indigo-500 focus:ring-4 focus:ring-indigo-100 appearance-none cursor-pointer"
                        defaultValue="15" // 기본 권장값 15명
                      >
                        {Array.from({ length: 20 }, (_, i) => {
                          const val = i + 1;
                          return (
                            <option key={val} value={val}>
                              {val}명
                            </option>
                          );
                        })}
                      </select>
                      {/* 커스텀 화살표 */}
                      <div className="pointer-events-none absolute inset-y-0 right-4 flex items-center text-slate-500">
                        <svg className="w-5 h-5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                          <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M19 9l-7 7-7-7" />
                        </svg>
                      </div>
                    </div>
                  </div>

                  {/* 안내 메모 */}
                  <div className="p-4 bg-slate-50 rounded-2xl border border-slate-200/60 flex gap-3 text-xs text-slate-600 leading-relaxed">
                    <span className="text-lg leading-none">💡</span>
                    <div>
                      이 프로그램은 학생 이름 입력 없이 <strong className="text-slate-800">학생1, 학생2...</strong> 형태로 자동 생성하여 곧바로 사용할 수 있는 쉽고 직관적인 단순 간편 버전입니다.
                    </div>
                  </div>

                  {/* 입장하기 버튼 */}
                  <button
                    id="enter_classroom_btn"
                    onClick={() => {
                      const selectEl = document.getElementById('student_select') as HTMLSelectElement;
                      if (selectEl) {
                        setStudentCount(parseInt(selectEl.value, 10));
                        playSound('success');
                      }
                    }}
                    className="w-full py-4 px-6 bg-indigo-600 hover:bg-indigo-700 text-white font-bold text-base rounded-xl shadow-lg shadow-indigo-100 hover:shadow-indigo-200 hover:-translate-y-0.5 active:translate-y-0 active:scale-98 transition-all flex items-center justify-center gap-2 cursor-pointer"
                  >
                    <span>교실 들어가기 🚪</span>
                  </button>
                </div>
              </div>
            </motion.div>
          ) : (
            
            // ==========================================
            // [ PHASE 2 : 메인 대시보드 및 교실 배치 ]
            // ==========================================
            <motion.div
              key="classroom_dashboard"
              initial={{ opacity: 0, y: 10 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: 10 }}
              transition={{ duration: 0.25 }}
              className="grid grid-cols-1 lg:grid-cols-12 gap-8 items-start"
            >
              
              {/* [좌측 영역] : 제어 패널 & 대시보드 통계 (lg 기준 4칸 점유) */}
              <div className="lg:col-span-4 space-y-6">
                
                {/* 실시간 현황 및 버튼 제어 카드 */}
                <div className="bg-white border border-slate-200 rounded-3xl p-6 shadow-md relative overflow-hidden">
                  <h2 className="text-lg font-bold font-display tracking-tight text-slate-900 border-b border-slate-100 pb-4 mb-4 flex items-center gap-2">
                    <LayoutGrid className="w-5 h-5 text-indigo-500" />
                    <span>배치 제어 대시보드</span>
                  </h2>

                  {/* 3대 핵심 현황 위젯 */}
                  <div className="grid grid-cols-3 gap-3 mb-6">
                    {/* 전체 학생수 */}
                    <div className="p-3 bg-indigo-50/50 border border-indigo-100 rounded-2xl text-center">
                      <div className="flex justify-center mb-1 text-indigo-500">
                        <Users className="w-4 h-4" />
                      </div>
                      <span className="text-[11px] font-semibold text-slate-500 block">학생 수</span>
                      <strong className="text-lg font-display font-bold text-indigo-700">{studentCount}명</strong>
                    </div>

                    {/* 지정된 빈자리 수 */}
                    <div className="p-3 bg-rose-50/50 border border-rose-100 rounded-2xl text-center">
                      <div className="flex justify-center mb-1 text-rose-500">
                        <X className="w-4 h-4" />
                      </div>
                      <span className="text-[11px] font-semibold text-slate-500 block">빈자리 (X)</span>
                      <strong className="text-lg font-display font-bold text-rose-600">{blockedSeats.length}석</strong>
                    </div>

                    {/* 사용 가능한 자리 수 */}
                    <div className={`p-3 border rounded-2xl text-center ${
                      isLayoutInvalid 
                        ? 'bg-amber-50 border-amber-200 text-amber-700' 
                        : 'bg-emerald-50/50 border-emerald-100 text-emerald-700'
                    }`}>
                      <div className="flex justify-center mb-1">
                        {isLayoutInvalid ? (
                          <AlertTriangle className="w-4 h-4 text-amber-500" />
                        ) : (
                          <CheckCircle2 className="w-4 h-4 text-emerald-500" />
                        )}
                      </div>
                      <span className="text-[11px] font-semibold text-slate-500 block">배치 가능</span>
                      <strong className="text-lg font-display font-bold">{availableSeatsCount}석</strong>
                    </div>
                  </div>

                  {/* 배치 적합성 확인 경고 깃발 */}
                  <div className="mb-6">
                    {isLayoutInvalid ? (
                      <div className="p-4 bg-amber-50 border border-amber-200/80 rounded-2xl text-xs text-amber-800 leading-relaxed space-y-1.5 animate-pulse">
                        <div className="font-bold flex items-center gap-1.5 text-amber-900">
                          <AlertTriangle className="w-4 h-4 text-amber-600 flex-shrink-0" />
                          <span>자리 배정 불가능 상태</span>
                        </div>
                        <p>
                          지정한 빈자리(X)를 제외하면 배치할 수 있는 자리가 <strong>{availableSeatsCount}개</strong>로 줄어들어, 전체 학생 <strong>{studentCount}명</strong>을 앉힐 수 없습니다.
                        </p>
                        <p className="font-semibold text-indigo-700">
                          💡 교실에서 붉은색 'X' 표시 자리를 클릭하여 지정 해제해 주세요.
                        </p>
                      </div>
                    ) : (
                      <div className="p-4 bg-emerald-50/40 border border-emerald-100 rounded-2xl text-xs text-slate-600 leading-relaxed flex items-start gap-2.5">
                        <CheckCircle2 className="w-4 h-4 text-emerald-500 flex-shrink-0 mt-0.5" />
                        <div>
                          <strong className="text-emerald-800 block mb-0.5">배치 가능 상태</strong>
                          {isPlaced ? (
                            <span>현재 무작위 자리 배치가 완료되었습니다! 언제든 섞기를 다시 실행할 수 있습니다.</span>
                          ) : (
                            <span>X 지정 완료 후 하단의 <strong className="text-slate-800">자리 무작위 배정</strong>을 눌러주세요.</span>
                          )}
                        </div>
                      </div>
                    )}
                  </div>

                  {/* 핵심 제어 작동 버튼 모음 */}
                  <div className="space-y-3">
                    
                    {/* 1. 자리 배정 / 다시 자리 배정 */}
                    <button
                      id="assign_seats_btn"
                      disabled={isLayoutInvalid || shuffling}
                      onClick={handleAssignSeats}
                      className={`w-full py-4 px-5 rounded-2xl font-extrabold text-base flex items-center justify-center gap-2 shadow-md transition-all active:scale-98 cursor-pointer ${
                        isLayoutInvalid
                          ? 'bg-slate-200 text-slate-400 border border-slate-300 cursor-not-allowed shadow-none'
                          : shuffling
                          ? 'bg-indigo-400 text-white cursor-wait'
                          : isPlaced
                          ? 'bg-indigo-600 hover:bg-indigo-700 text-white shadow-indigo-100 hover:shadow-indigo-200 hover:-translate-y-0.5'
                          : 'bg-emerald-600 hover:bg-emerald-700 text-white shadow-emerald-100 hover:shadow-emerald-200 hover:-translate-y-0.5'
                      }`}
                    >
                      {shuffling ? (
                        <>
                          <RefreshCw className="w-5 h-5 animate-spin" />
                          <span>자리 열심히 섞는 중...</span>
                        </>
                      ) : isPlaced ? (
                        <>
                          <RefreshCw className="w-5 h-5" />
                          <span>다시 자리 배정하기 🔄</span>
                        </>
                      ) : (
                        <>
                          <Sparkles className="w-5 h-5 animate-pulse" />
                          <span>자리 무작위 배정 시작 🎲</span>
                        </>
                      )}
                    </button>

                    {/* 2. 배치 초기화 (배치가 되어있을 때만 노출) */}
                    {isPlaced && (
                      <button
                        id="reset_placement_btn"
                        disabled={shuffling}
                        onClick={handleResetPlacementOnly}
                        className="w-full py-3 px-4 bg-white hover:bg-slate-50 border border-slate-200 text-slate-600 hover:text-slate-800 font-bold text-sm rounded-xl shadow-sm transition-all active:scale-95 flex items-center justify-center gap-2 cursor-pointer"
                      >
                        <RotateCcw className="w-4 h-4 text-slate-500" />
                        <span>배치 결과 비우기</span>
                      </button>
                    )}

                    {/* 3. 빈자리 지정 전체 초기화 (X 모두 해제) */}
                    {blockedSeats.length > 0 && (
                      <button
                        id="clear_blocked_btn"
                        disabled={shuffling}
                        onClick={handleClearAllBlocked}
                        className="w-full py-3 px-4 bg-rose-50 hover:bg-rose-100 border border-rose-200 text-rose-700 font-bold text-sm rounded-xl shadow-sm transition-all active:scale-95 flex items-center justify-center gap-2 cursor-pointer"
                      >
                        <X className="w-4 h-4 text-rose-500" />
                        <span>모든 빈자리(X) 지정 해제 🧹</span>
                      </button>
                    )}

                  </div>
                </div>

                {/* 간단 안내 팁 카드 */}
                <div className="bg-slate-100 border border-slate-200 rounded-2xl p-5 text-xs text-slate-500 leading-relaxed">
                  <h4 className="font-bold text-slate-700 mb-1.5 flex items-center gap-1.5">
                    💡 빠른 안내 가이드
                  </h4>
                  <p className="mb-2">
                    - <strong>X 설정:</strong> 자리 배정 시작 전에 교실 배치도에서 빈칸으로 둘 자리를 자유롭게 마우스로 터치하거나 클릭하세요.
                  </p>
                  <p className="mb-2">
                    - <strong>남은 빈자리:</strong> 만약 총 좌석 수(20개)에서 학생 수 및 빈자리(X)를 뺀 나머지가 있다면, 그 공간은 자동으로 빈자리가 됩니다.
                  </p>
                  <p>
                    - <strong>인원수 변경:</strong> 상단 좌측의 <span className="font-semibold text-slate-700">← 화살표</span>를 누르면 처음 화면으로 나가 언제든 학생 인원수를 바꿀 수 있습니다.
                  </p>
                </div>

              </div>

              {/* [우측 영역] : 교실 레이아웃 화면 (lg 기준 8칸 점유) */}
              <div className="lg:col-span-8 space-y-6">
                
                {/* 칠판/교탁 가상 인디케이터 (앞방향 지시 역할) */}
                <div className="relative">
                  <div className="absolute inset-x-0 -top-3 flex justify-center">
                    <span className="bg-slate-800 text-slate-200 text-[10px] uppercase tracking-widest px-3 py-1 rounded-full font-mono font-medium shadow-sm">
                      Front of Classroom
                    </span>
                  </div>
                  <div className="w-full bg-slate-800 border-2 border-slate-700 text-slate-100 rounded-2xl py-4 text-center shadow-md relative overflow-hidden">
                    <div className="absolute inset-0 bg-gradient-to-b from-slate-700/30 to-transparent pointer-events-none" />
                    <span className="font-bold tracking-wider text-sm md:text-base flex items-center justify-center gap-2">
                      <span>📢</span>
                      <span>교 탁 (칠 판 방 향)</span>
                      <span>📢</span>
                    </span>
                  </div>
                </div>

                {/* 교실 배치도 4x5 격자판 */}
                <div className="bg-slate-200/60 border border-slate-300/40 rounded-3xl p-4 md:p-6 shadow-inner relative">
                  
                  {/* 교실 그리드 컨테이너 */}
                  <div className="grid grid-cols-5 gap-3 sm:gap-4 md:gap-5 max-w-4xl mx-auto">
                    {SEATS_LAYOUT.map((seat) => {
                      // 현재 자리에 배정된 학생 이름 확인
                      const currentStudent = assignedSeats[seat.id];
                      
                      // 셔플 진행 중일 때는 임시 학생명 사용
                      const displayStudent = shuffling ? tempAssignedSeats[seat.id] : currentStudent;
                      
                      // 이 자리가 빈자리(X)로 설정된 상태인지
                      const isBlocked = blockedSeats.includes(seat.id);
                      
                      // 학생 배정 유무 (최종 완료 혹은 셔플 중)
                      const hasStudent = !!displayStudent;

                      // 카드 상태에 따른 유연한 스타일 구성
                      let cardStyle = "bg-white border-slate-200 text-slate-800 shadow-sm hover:border-slate-300 hover:shadow";
                      if (isBlocked) {
                        cardStyle = "bg-rose-50/70 border-rose-300 border-2 text-rose-700 shadow-inner";
                      } else if (hasStudent) {
                        cardStyle = "bg-gradient-to-br from-indigo-50 to-white border-2 border-indigo-400 text-indigo-900 shadow-md ring-2 ring-indigo-100";
                      } else if (isPlaced) {
                        // 자리 배치가 끝났는데도 채워지지 않은 남은 빈자리
                        cardStyle = "bg-slate-100 border-2 border-dashed border-slate-300 text-slate-400 shadow-inner";
                      } else {
                        // 배치 전, 배치 가능 대기 상태
                        cardStyle = "bg-white border-2 border-dashed border-slate-300 hover:border-indigo-300 text-slate-400 hover:text-indigo-500 cursor-pointer hover:bg-indigo-50/30 transition-all";
                      }

                      return (
                        <motion.button
                          key={seat.id}
                          id={`seat_card_${seat.id}`}
                          onClick={() => handleSeatClick(seat.id)}
                          layout
                          whileHover={!shuffling ? { scale: 1.03 } : {}}
                          whileTap={!shuffling ? { scale: 0.97 } : {}}
                          className={`aspect-square sm:aspect-[4/3] md:aspect-[5/4] rounded-2xl flex flex-col justify-between p-2 sm:p-3 relative overflow-hidden transition-all duration-200 select-none ${cardStyle}`}
                          title={`좌석 ${seat.id}번 (클릭 시 상태 전환)`}
                        >
                          {/* 좌측 상단 좌석 번호 인덱스 라벨 */}
                          <div className="flex items-center justify-between w-full">
                            <span className={`text-[10px] md:text-xs font-mono font-bold px-2 py-0.5 rounded-full ${
                              isBlocked 
                                ? 'bg-rose-100 text-rose-800' 
                                : hasStudent 
                                ? 'bg-indigo-100 text-indigo-800' 
                                : 'bg-slate-100 text-slate-500'
                            }`}>
                              {seat.id}
                            </span>
                            
                            {/* 미세 데코레이션 코너 */}
                            {isBlocked && (
                              <span className="text-[10px] font-semibold text-rose-500 font-sans">
                                제외됨
                              </span>
                            )}
                          </div>

                          {/* 카드 내부 주요 콘텐츠 (중앙 정렬) */}
                          <div className="flex-1 flex flex-col items-center justify-center w-full my-auto">
                            <AnimatePresence mode="wait">
                              {isBlocked ? (
                                <motion.div
                                  key="blocked-icon"
                                  initial={{ opacity: 0, scale: 0.5 }}
                                  animate={{ opacity: 1, scale: 1 }}
                                  exit={{ opacity: 0, scale: 0.5 }}
                                  className="text-center"
                                >
                                  <span className="text-xl sm:text-2xl md:text-3xl font-extrabold text-rose-600 font-sans tracking-tighter block leading-none">
                                    X
                                  </span>
                                  <span className="text-[9px] md:text-[10px] font-bold text-rose-500 block mt-0.5">
                                    빈자리 지정
                                  </span>
                                </motion.div>
                              ) : hasStudent ? (
                                <motion.div
                                  key={`student-${displayStudent}`}
                                  initial={{ opacity: 0, y: 5 }}
                                  animate={{ opacity: 1, y: 0 }}
                                  exit={{ opacity: 0, y: -5 }}
                                  transition={{ duration: 0.15 }}
                                  className="text-center"
                                >
                                  <span className="text-base sm:text-lg md:text-xl font-bold tracking-tight text-slate-950 font-sans block leading-none">
                                    {displayStudent}
                                  </span>
                                  {shuffling && (
                                    <span className="text-[8px] md:text-[9px] font-medium text-indigo-400 block mt-1 animate-pulse">
                                      SHUFFLING
                                    </span>
                                  )}
                                </motion.div>
                              ) : (
                                <motion.div
                                  key="empty-vacancy"
                                  initial={{ opacity: 0 }}
                                  animate={{ opacity: 0.7 }}
                                  className="text-center"
                                >
                                  <span className="text-xs sm:text-sm font-semibold text-slate-400 block font-sans">
                                    빈자리
                                  </span>
                                </motion.div>
                              )}
                            </AnimatePresence>
                          </div>
                          
                          {/* 하단 미세 가이드 터치영역 지시선 */}
                          {!shuffling && !isBlocked && !hasStudent && !isPlaced && (
                            <span className="text-[7px] md:text-[8px] font-semibold text-slate-300 block text-center w-full select-none">
                              터치해 제외하기
                            </span>
                          )}
                        </motion.button>
                      );
                    })}
                  </div>

                </div>

                {/* 교실 뒤쪽 사물함/출입문 안내 데코 */}
                <div className="flex justify-between items-center text-xs text-slate-400 font-sans px-2">
                  <span className="flex items-center gap-1">
                    🚪 뒷문 방향
                  </span>
                  <span className="font-mono">
                    CLASSROOM REAR (4 × 5 GRID)
                  </span>
                  <span>
                    🗄️ 사물함 구역
                  </span>
                </div>

              </div>

            </motion.div>
          )}
        </AnimatePresence>

      </main>

      {/* --- 최하단 카피라이트/푸터 --- */}
      <footer className="bg-white border-t border-slate-200 mt-auto py-6">
        <div className="max-w-7xl mx-auto px-4 text-center space-y-2">
          <p className="text-sm text-slate-500 font-medium">
            교실 자리 바꾸기 프로그램 — 선생님의 편리한 수업 준비를 돕습니다.
          </p>
          <p className="text-xs text-slate-400 font-sans">
            © 2026 Classroom Seating Planner. All rights reserved. (새로고침하면 메모리가 모두 초기화됩니다)
          </p>
        </div>
      </footer>
      
    </div>
  );
}
