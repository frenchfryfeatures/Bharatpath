"use client";

import { useMemo } from "react";

import { getApiErrorCode } from "@/lib/api/error-message";
import { useAppDispatch } from "@/store/hooks";
import { learningApi } from "@/store/student/learning.api";

import type { PhotoServer } from "./send-photos";

/** What sending and deleting photos asks of the server. It goes on working
 * after the screen that started it is gone. */
export function usePhotoServer(id: string): PhotoServer {
  const dispatch = useAppDispatch();
  return useMemo(() => {
    const { issueAnswerPhotos, completeAnswerPhotos, turnInterviewCameraOff, getCameraTips } = learningApi.endpoints;
    return {
      links: (index, sizes) => dispatch(issueAnswerPhotos.initiate({ id, index, sizes })).unwrap(),
      finished: (index, cameraOffSeconds) => dispatch(completeAnswerPhotos.initiate({ id, index, cameraOffSeconds })).unwrap(),
      tips: async () => (await dispatch(getCameraTips.initiate(id, { forceRefetch: true, subscribe: false })).unwrap()).tips,
      cameraOff: () => dispatch(turnInterviewCameraOff.initiate(id)).unwrap(),
      codeOf: getApiErrorCode,
    };
  }, [dispatch, id]);
}
