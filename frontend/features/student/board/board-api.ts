import { baseApi } from "@/store/api/base-api";
import {
  mapApplication,
  type ApplicationResponse,
} from "@/store/student/student.api";
import type { JobApplication } from "@/features/student/types";
import { boardQuery, type BoardPage, type Filters } from "./board-filters";

const boardApi = baseApi.injectEndpoints({
  endpoints: (build) => ({
    studentBoard: build.infiniteQuery<
      BoardPage<JobApplication>,
      Filters,
      string | undefined
    >({
      infiniteQueryOptions: {
        initialPageParam: undefined,
        getNextPageParam: (last) => last.next_cursor ?? undefined,
      },
      query: ({ queryArg, pageParam }) => boardQuery(queryArg, pageParam),
      transformResponse: (data: BoardPage<ApplicationResponse>) => ({
        ...data,
        items: data.items.map(mapApplication),
      }),
      providesTags: [{ type: "Application", id: "STUDENT_LIST" }],
    }),
  }),
});
export const { useStudentBoardInfiniteQuery } = boardApi;
